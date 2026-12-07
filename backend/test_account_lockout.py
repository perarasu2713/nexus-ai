"""
NEXUS AI: account lockout test.

Before running, set ACCOUNT_LOCKOUT_MINUTES=1 in backend/.env and
restart the API, so the test only waits about one minute.

Run from the backend folder while the API is running:
    python test_account_lockout.py

Uses a TEST account (it will be locked for one minute).
"""

import getpass
import json
import time
import urllib.error
import urllib.request

BASE_URL = "http://127.0.0.1:8000/api/v1"
MAX_ATTEMPTS = 5          # must match MAX_FAILED_LOGIN_ATTEMPTS (default 5)
WRONG_PASSWORD = "Definitely-Wrong-1"

results: list[tuple[str, bool]] = []


def login(email: str, password: str) -> tuple[int, dict | None, str | None]:
    data = json.dumps({"email": email, "password": password}).encode("utf-8")
    request = urllib.request.Request(BASE_URL + "/auth/login", data=data, method="POST")
    request.add_header("Content-Type", "application/json")

    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.status, json.loads(response.read()), None
    except urllib.error.HTTPError as error:
        raw = error.read()
        body = json.loads(raw) if raw else None
        return error.code, body, error.headers.get("Retry-After")


def check(name, condition, detail=""):
    results.append((name, bool(condition)))
    print(f"[{'PASS' if condition else 'FAIL'}] {name} {detail}")


def main():
    print("\nNEXUS AI ACCOUNT LOCKOUT TEST")
    print("=" * 45)
    email = input("Test account email: ").strip()
    password = getpass.getpass("Test account password: ")

    status, _, _ = login(email, password)
    check("1. Correct login resets the counter -> 200", status == 200, f"(got {status})")
    if status != 200:
        print("Fix the test account password first.")
        return

    for attempt in range(1, MAX_ATTEMPTS):
        status, _, _ = login(email, WRONG_PASSWORD)
        check(f"{attempt + 1}. Wrong password #{attempt} -> 401", status == 401, f"(got {status})")

    status, body, retry_after = login(email, WRONG_PASSWORD)
    check(f"{MAX_ATTEMPTS + 1}. Wrong password #{MAX_ATTEMPTS} locks the account -> 429",
          status == 429, f"(got {status})")
    if body:
        print(f"     Message: {body.get('detail')}")
    check(f"{MAX_ATTEMPTS + 2}. Response includes Retry-After", bool(retry_after), f"({retry_after}s)")

    status, _, _ = login(email, password)
    check(f"{MAX_ATTEMPTS + 3}. CORRECT password while locked -> 429", status == 429, f"(got {status})")

    status, _, _ = login("nobody.at.all@example.com", WRONG_PASSWORD)
    check(f"{MAX_ATTEMPTS + 4}. Unknown email still -> 401", status == 401, f"(got {status})")

    wait_seconds = int(retry_after or 60) + 3
    print(f"\nWaiting {wait_seconds} seconds for the lock to expire...")
    time.sleep(wait_seconds)

    status, _, _ = login(email, password)
    check(f"{MAX_ATTEMPTS + 5}. Correct password after lock expires -> 200", status == 200, f"(got {status})")

    status, _, _ = login(email, WRONG_PASSWORD)
    check(f"{MAX_ATTEMPTS + 6}. One wrong password after unlock -> 401 (not locked)",
          status == 401, f"(got {status})")

    status, _, _ = login(email, password)
    check(f"{MAX_ATTEMPTS + 7}. Correct password resets the counter -> 200", status == 200, f"(got {status})")


if __name__ == "__main__":
    main()
    passed = sum(1 for _, ok in results if ok)
    print("=" * 45)
    print(f"RESULT: {passed}/{len(results)} checks passed")