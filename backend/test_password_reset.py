"""
NEXUS AI: password reset test.

Run from the backend folder while the API is running:
    python test_password_reset.py

The reset email is printed in the UVICORN terminal (console email
backend). The script asks you to paste the link from there.
At the end the test account's password is set back to the original.
"""

import getpass
import json
import urllib.error
import urllib.request

BASE_URL = "http://127.0.0.1:8000/api/v1"
TEMP_PASSWORD = "TempReset789"

results: list[tuple[str, bool]] = []


def call(method, path, body=None, token=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(BASE_URL + path, data=data, method=method)
    request.add_header("Content-Type", "application/json")

    if token:
        request.add_header("Authorization", f"Bearer {token}")

    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            raw = response.read()
            return response.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as error:
        raw = error.read()
        return error.code, (json.loads(raw) if raw else None)


def check(name, condition, detail=""):
    results.append((name, bool(condition)))
    print(f"[{'PASS' if condition else 'FAIL'}] {name} {detail}")


def extract_token(text: str) -> str:
    text = text.strip()
    if "#token=" in text:
        return text.split("#token=", 1)[1].strip()
    return text


def main():
    print("\nNEXUS AI PASSWORD RESET TEST")
    print("=" * 45)
    email = input("Test account email: ").strip()
    password = getpass.getpass("Test account CURRENT password: ")

    status, unknown_body = call("POST", "/auth/forgot-password", {"email": "nobody.at.all@example.com"})
    check("1. Forgot password (unknown email) -> 202", status == 202, f"(got {status})")

    status, known_body = call("POST", "/auth/forgot-password", {"email": email})
    check("2. Forgot password (test account) -> 202", status == 202, f"(got {status})")

    check("3. Both responses are identical (no email discovery)",
          unknown_body == known_body)

    print("\nNow look at the UVICORN terminal. Copy the reset link")
    print("(it contains '#token=') and paste it here.")
    token = extract_token(input("Reset link: "))

    status, _ = call("POST", "/auth/reset-password",
                     {"token": "x" * 43, "new_password": TEMP_PASSWORD})
    check("4. Invalid token -> 400", status == 400, f"(got {status})")

    status, _ = call("POST", "/auth/reset-password",
                     {"token": token, "new_password": "onlyletters"})
    check("5. Weak new password -> 422", status == 422, f"(got {status})")

    status, _ = call("POST", "/auth/reset-password",
                     {"token": token, "new_password": TEMP_PASSWORD})
    check("6. Valid reset -> 200", status == 200, f"(got {status})")

    status, _ = call("POST", "/auth/reset-password",
                     {"token": token, "new_password": "AnotherPass1"})
    check("7. Same link used again -> 400 (single use)", status == 400, f"(got {status})")

    status, _ = call("POST", "/auth/login", {"email": email, "password": password})
    check("8. Login with OLD password -> 401", status == 401, f"(got {status})")

    status, body = call("POST", "/auth/login", {"email": email, "password": TEMP_PASSWORD})
    check("9. Login with NEW password -> 200", status == 200, f"(got {status})")

    if status == 200:
        access_token = body["data"]["access_token"]
        status, _ = call("POST", "/auth/change-password",
                         {"current_password": TEMP_PASSWORD, "new_password": password},
                         token=access_token)
        check("10. Password set back to the original -> 200", status == 200, f"(got {status})")
        if status != 200:
            print(f"\n!! The test account password is now: {TEMP_PASSWORD}")

    # Rate limit: 1 request above was sent; send 3 more. The 4th is
    # throttled silently (same response), visible in the audit log.
    statuses = [call("POST", "/auth/forgot-password", {"email": email})[0] for _ in range(3)]
    check("11. Repeated requests still return 202 (throttling is silent)",
          statuses == [202, 202, 202], f"(got {statuses})")


if __name__ == "__main__":
    main()
    passed = sum(1 for _, ok in results if ok)
    print("=" * 45)
    print(f"RESULT: {passed}/{len(results)} checks passed")