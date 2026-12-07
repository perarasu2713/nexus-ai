"""
NEXUS AI: password change test.

Run from the backend folder while the API is running:
    python test_change_password.py

Uses a TEST account. The password is changed to a temporary value
and then changed back, so the account ends with its original password.
"""

import getpass
import json
import urllib.error
import urllib.request

BASE_URL = "http://127.0.0.1:8000/api/v1"
COOKIE_NAME = "nexus_refresh"
TEMP_PASSWORD = "TempPass456"

results: list[tuple[str, bool]] = []


def call(method, path, body=None, cookie=None, token=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(BASE_URL + path, data=data, method=method)
    request.add_header("Content-Type", "application/json")

    if cookie:
        request.add_header("Cookie", f"{COOKIE_NAME}={cookie}")

    if token:
        request.add_header("Authorization", f"Bearer {token}")

    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            status, headers, raw = response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        status, headers, raw = error.code, error.headers, error.read()

    new_cookie = None
    for header in headers.get_all("Set-Cookie") or []:
        if header.startswith(COOKIE_NAME + "="):
            value = header.split(";", 1)[0].split("=", 1)[1].strip('"')
            new_cookie = value or ""

    try:
        payload = json.loads(raw) if raw else None
    except json.JSONDecodeError:
        payload = None

    return status, payload, new_cookie


def check(name, condition, detail=""):
    results.append((name, bool(condition)))
    print(f"[{'PASS' if condition else 'FAIL'}] {name} {detail}")


def main():
    print("\nNEXUS AI PASSWORD CHANGE TEST")
    print("=" * 45)
    email = input("Test account email: ").strip()
    password = getpass.getpass("Test account CURRENT password: ")

    status, body, cookie_1 = call("POST", "/auth/login", {"email": email, "password": password})
    check("1. Login returns 200", status == 200, f"(got {status})")
    if status != 200:
        return
    token_1 = body["data"]["access_token"]

    status, _, _ = call("POST", "/auth/change-password",
                        {"current_password": "Wrong-Password-1", "new_password": TEMP_PASSWORD},
                        token=token_1)
    check("2. Wrong current password -> 400", status == 400, f"(got {status})")

    status, _, _ = call("POST", "/auth/change-password",
                        {"current_password": password, "new_password": "onlyletters"},
                        token=token_1)
    check("3. Weak new password (no number) -> 422", status == 422, f"(got {status})")

    status, _, _ = call("POST", "/auth/change-password",
                        {"current_password": password, "new_password": password},
                        token=token_1)
    check("4. Same as current password -> 422", status == 422, f"(got {status})")

    status, body, cookie_2 = call("POST", "/auth/change-password",
                                  {"current_password": password, "new_password": TEMP_PASSWORD},
                                  token=token_1)
    check("5. Valid change -> 200", status == 200, f"(got {status})")
    check("6. Change issues a new refresh cookie", bool(cookie_2) and cookie_2 != cookie_1)
    if status != 200:
        return
    token_2 = body["data"]["access_token"]

    status, _, _ = call("GET", "/audit-logs?page_size=1", token=token_1)
    check("7. Old access token rejected -> 401", status == 401, f"(got {status})")

    status, _, _ = call("POST", "/auth/refresh", cookie=cookie_1)
    check("8. Old refresh cookie rejected -> 401", status == 401, f"(got {status})")

    status, _, _ = call("GET", "/audit-logs?page_size=1", token=token_2)
    check("9. New access token works -> 200", status == 200, f"(got {status})")

    status, _, _ = call("POST", "/auth/login", {"email": email, "password": password})
    check("10. Login with OLD password -> 401", status == 401, f"(got {status})")

    status, body, _ = call("POST", "/auth/login", {"email": email, "password": TEMP_PASSWORD})
    check("11. Login with NEW password -> 200", status == 200, f"(got {status})")
    if status != 200:
        return
    token_3 = body["data"]["access_token"]

    status, _, _ = call("POST", "/auth/change-password",
                        {"current_password": TEMP_PASSWORD, "new_password": password},
                        token=token_3)
    check("12. Change back to original password -> 200", status == 200, f"(got {status})")
    if status != 200:
        print(f"\n!! The test account password is now: {TEMP_PASSWORD}")


if __name__ == "__main__":
    main()
    passed = sum(1 for _, ok in results if ok)
    print("=" * 45)
    print(f"RESULT: {passed}/{len(results)} checks passed")