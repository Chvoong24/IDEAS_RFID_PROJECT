import json

import pytest

import data_v2

# Fa_2024 is always past and Fa_2099 always current, whatever today's date is
# (with no semesters in the database, the import uses today's date as "now").
PARTICIPANTS_CSV = '''First name,Last name,Email address,Groups
Ada,Lovelace,ada@wesleyan.edu,"Course Fa_2024 ENGR 101 Smith, Course Fa_2099 IDEA 170 Lee/Park"
Grace,Hopper,grace@wesleyan.edu,patron
'''


def test_parse_course_group():
    assert data_v2.parse_course_group('Course Fa_2024 ENGR 101 Smith') == {
        'code': 'ENGR 101',
        'sem': {'term': 'Fa', 'year': 2024, 'key': '2024-3'},
        'instructors': ['Smith'],
    }


def test_parse_course_group_multiple_instructors():
    group = data_v2.parse_course_group('Course Sp_2025 IDEA 170 Lee/Park')
    assert group['code'] == 'IDEA 170'
    assert group['sem']['key'] == '2025-1'
    assert group['instructors'] == ['Lee', 'Park']


def test_parse_course_group_drops_section_suffix():
    # Moodle does not carry sections, so "101-01" is the same course as "101".
    group = data_v2.parse_course_group('Course Fa_2024 ENGR 101-01 Smith')
    assert group['code'] == 'ENGR 101'


def test_parse_course_group_rejects_non_course_groups():
    assert data_v2.parse_course_group('patron') is None
    assert data_v2.parse_course_group('') is None
    assert data_v2.parse_course_group('Course 2024 ENGR 101 Smith') is None


def test_import_preview_writes_nothing(client_as, conn):
    admin = client_as('admin@wesleyan.edu', 'admin')
    post = admin.post('/api/admin/import/participants', json={'csv': PARTICIPANTS_CSV})
    assert post.status_code == 200

    result = post.json['result']
    assert result['people'] == 2
    assert result['newProfiles'] == 2
    assert result['current'] == 1  # Ada, through IDEA 170 (Fa_2099)
    assert result['past'] == 1     # Ada, through ENGR 101 (Fa_2024)

    # A preview must not write anything.
    assert conn.execute('SELECT COUNT(*) FROM profiles').fetchone()[0] == 0
    assert conn.execute('SELECT COUNT(*) FROM courses').fetchone()[0] == 0 
    
def test_import_apply_writes_profiles_and_course(client_as, conn):
    admin = client_as('admin@wesleyan.edu', 'admin')
    post = admin.post('/api/admin/import/participants', json={'csv': PARTICIPANTS_CSV, 'apply' : True})
    assert post.status_code == 200

    # New course IDs come from next_id, in the order codes first appear in the CSV.
    codes = [row['code'] for row in conn.execute('SELECT code FROM courses ORDER BY id')]
    assert codes == ['ENGR 101', 'IDEA 170']

    ada = conn.execute('SELECT * FROM profiles WHERE email = ?', ('ada@wesleyan.edu',)).fetchone()
    assert json.loads(ada['courses_taken']) == ['CO-01']    # ENGR 101, Fa_2024
    assert json.loads(ada['courses_current']) == ['CO-02']  # IDEA 170, Fa_2099
    assert ada['affiliation'] == 'Student'


def test_import_rerun_changes_nothing(client_as, conn):
    admin = client_as('admin@wesleyan.edu', 'admin')
    first = admin.post('/api/admin/import/participants', json={'csv': PARTICIPANTS_CSV, 'apply': True})
    assert first.status_code == 200

    rerun = admin.post('/api/admin/import/participants', json={'csv': PARTICIPANTS_CSV, 'apply': True})
    assert rerun.status_code == 200

    result = rerun.json['result']
    assert result['newProfiles'] == 0
    assert result['updatedProfiles'] == 0
    assert result['newCourses'] == []

    # The counts above are the import's own report; the row counts check what it actually did.
    assert conn.execute('SELECT COUNT(*) FROM profiles').fetchone()[0] == 2
    assert conn.execute('SELECT COUNT(*) FROM courses').fetchone()[0] == 2
    
def test_import_is_admin_only(client_as, conn):
    manager = client_as('mgr@wesleyan.edu', 'manager')
    post = manager.post('/api/admin/import/participants', json={'csv': PARTICIPANTS_CSV, 'apply': True})
    assert post.status_code == 403
    assert conn.execute('SELECT COUNT(*) FROM profiles').fetchone()[0] == 0
    assert conn.execute('SELECT COUNT(*) FROM courses').fetchone()[0] == 0


@pytest.mark.xfail(strict=True, reason='Known bug: profile_values keeps only non-retired courses '
                                       '(people_v2.py:165), so a profile save drops retired courses '
                                       'from courses_taken. Fixed by the "one course list" task.')
def test_profile_save_keeps_retired_course(client_as, conn):
    admin = client_as('admin@wesleyan.edu', 'admin')
    post = admin.post('/api/admin/import/participants', json={'csv': PARTICIPANTS_CSV, 'apply': True})
    assert post.status_code == 200
    assert admin.post('/api/admin/courses/CO-01/retire').status_code == 200  # ENGR 101

    ada = client_as('ada@wesleyan.edu', 'student')
    save = ada.post('/api/profile', json={
        'firstName': 'Ada', 'lastName': 'Lovelace', 'affiliation': 'Student',
        'coursesTaken': ['CO-01'], 'coursesCurrent': ['CO-02'],
    })
    assert save.status_code == 200

    row = conn.execute('SELECT courses_taken FROM profiles WHERE email = ?', ('ada@wesleyan.edu',)).fetchone()
    assert json.loads(row['courses_taken']) == ['CO-01']
