def test_health_check(client):
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["database"] == "ok"


def test_register_login_refresh_and_me(client):
    register_payload = {
        "name": "Ada Lovelace",
        "email": "ada@example.com",
        "password": "StrongPassword123!",
    }
    res = client.post("/api/v1/auth/register", json=register_payload)
    assert res.status_code == 201
    tokens = res.json()
    assert tokens["access_token"]
    assert tokens["refresh_token"]
    assert tokens["user"]["email"] == "ada@example.com"
    assert tokens["user"]["name"] == "Ada Lovelace"

    # Duplicate email fails
    dup_res = client.post("/api/v1/auth/register", json=register_payload)
    assert dup_res.status_code == 409

    # Login succeeds
    login_res = client.post(
        "/api/v1/auth/login",
        json={"email": "ADA@example.com", "password": "StrongPassword123!"},
    )
    assert login_res.status_code == 200
    login_data = login_res.json()
    access_token = login_data["access_token"]
    refresh_token = login_data["refresh_token"]

    # Wrong password fails
    bad_login = client.post(
        "/api/v1/auth/login",
        json={"email": "ada@example.com", "password": "WrongPassword!"},
    )
    assert bad_login.status_code == 401

    # Access protected /me endpoint
    me_res = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "ada@example.com"

    # Unauthenticated /me fails
    unauth_res = client.get("/api/v1/auth/me")
    assert unauth_res.status_code == 401

    # Refresh token issues new tokens
    refresh_res = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_token},
    )
    assert refresh_res.status_code == 200
    assert refresh_res.json()["access_token"]

    # Update profile
    patch_res = client.patch(
        "/api/v1/auth/me",
        json={"name": "Augusta Ada"},
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["name"] == "Augusta Ada"

    # Logout endpoint
    logout_res = client.post("/api/v1/auth/logout")
    assert logout_res.status_code == 200
