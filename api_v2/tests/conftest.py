import pytest
from config_v2 import Config
from server_v2 import create_app
import db_v2 as db

@pytest.fixture
def app(tmp_path):
    cfg = Config(
        TESTING=True,
        DEV_LOGIN=True,
        DATA_DIR=tmp_path,
        OWNER_EMAIL='owner@wesleyan.edu'
    )
    return create_app(cfg)

@pytest.fixture
def conn(app):
    connection = db.connect(app.ms.DB_PATH)
    yield connection
    connection.close()
    
@pytest.fixture
def client_as(app, conn):
    def _make(email, role):
        conn.execute('INSERT INTO users (email, role, created) VALUES (?,?,?) '
                     'ON CONFLICT(email) DO UPDATE SET role = excluded.role ',
                     (email, role, db.now()))
        client = app.test_client()
        response = client.post('/api/auth/dev', json={'email': email})
        assert response.status_code == 200
        return client
    return _make

