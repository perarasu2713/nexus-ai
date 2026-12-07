"""
NEXUS AI: refresh-token rotation, reuse detection and logout test.

Run from the backend folder while the API is running:
    python test_refresh_rotation.py

Uses only the Python standard library. Use a TEST account.
"""

import getpass
import json
import time
import urllib.error
import urllib.request

BASE_URL = "http://127.0.0.1:8000/api/v1"
COOKIE_NAME = "nexus_refresh"
GRACE_SECONDS = 30

results: list[tuple[str, bool, str]] = []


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
    results.append((name, bool(condition), detail))
    print(f"[{'PASS' if condition else 'FAIL'}] {name} {detail}")


def main():
    print("\nNEXUS AI REFRESH TOKEN TEST")
    print("=" * 45)
    email = input("Test account email: ").strip()
    password = getpass.getpass("Test account password: ")

    # 1. Login
    status, body, cookie_a = call("POST", "/auth/login", {"email": email, "password": password})
    check("1. Login returns 200", status == 200, f"(got {status})")
    check("2. Login sets refresh cookie", bool(cookie_a))
    if status != 200 or not cookie_a:
        return
    token_1 = body["data"]["access_token"]

    # 2. Access token works
    status, _, _ = call("GET", "/audit-logs?page_size=1", token=token_1)
    check("3. Access token accepted", status == 200, f"(got {status})")

    # 3. Refresh rotates the cookie
    status, body, cookie_b = call("POST", "/auth/refresh", cookie=cookie_a)
    check("4. Refresh returns 200", status == 200, f"(got {status})")
    check("5. Refresh rotates the cookie", bool(cookie_b) and cookie_b != cookie_a)
    if status != 200 or not cookie_b:
        return
    token_2 = body["data"]["access_token"]

    # 4. Immediate reuse of the old cookie = race (409), nothing revoked
    status, _, _ = call("POST", "/auth/refresh", cookie=cookie_a)
    check("6. Old cookie within grace window -> 409", status == 409, f"(got {status})")

    # 5. Reuse after grace window = theft
    wait = GRACE_SECONDS + 2
    print(f"\nWaiting {wait} seconds to pass the grace window...")
    time.sleep(wait)

    status, _, _ = call("POST", "/auth/refresh", cookie=cookie_a)
    check("7. Old cookie after grace window -> 401 (reuse detected)", status == 401, f"(got {status})")

    status, _, _ = call("POST", "/auth/refresh", cookie=cookie_b)
    check("8. Newest cookie also ended after reuse -> 401", status == 401, f"(got {status})")

    status, _, _ = call("GET", "/audit-logs?page_size=1", token=token_2)
    check("9. Access token rejected after reuse -> 401", status == 401, f"(got {status})")

    # 6. Fresh login, then logout
    status, body, cookie_c = call("POST", "/auth/login", {"email": email, "password": password})
    check("10. Second login returns 200", status == 200, f"(got {status})")
    if status != 200 or not cookie_c:
        return
    token_3 = body["data"]["access_token"]

    status, _, cleared = call("POST", "/auth/logout", cookie=cookie_c)
    check("11. Logout returns 200", status == 200, f"(got {status})")
    check("12. Logout clears the cookie", cleared == "")

    status, _, _ = call("GET", "/audit-logs?page_size=1", token=token_3)
    check("13. Access token rejected immediately after logout -> 401", status == 401, f"(got {status})")

    status, _, _ = call("POST", "/auth/refresh", cookie=cookie_c)
    check("14. Refresh after logout -> 401", status == 401, f"(got {status})")

    status, _, _ = call("POST", "/auth/logout", cookie=cookie_c)
    check("15. Second logout is safe -> 200", status == 200, f"(got {status})")


if __name__ == "__main__":
    main()
    passed = sum(1 for _, ok, _ in results if ok)
    print("=" * 45)
    print(f"RESULT: {passed}/{len(results)} checks passed")