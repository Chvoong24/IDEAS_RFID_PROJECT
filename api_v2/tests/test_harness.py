def test_roles_sign_in(client_as):
    owner = client_as('owner@wesleyan.edu', 'owner')
    manager = client_as('mgr@wesleyan.edu', 'manager')
    student = client_as('stu@wesleyan.edu', 'student')
    assert owner.get('/api/me').json['role'] == 'owner'
    assert manager.get('/api/me').json['role'] == 'manager'
    assert student.get('/api/me').json['role'] == 'student'
    
def test_seed_manager_trains_one_station(seed, client_as):
    manager = client_as("mgr@wesleyan.edu", 'manager')
    assert manager.get('/api/me').json['me']['canAward'] == ['BG-01']
    