from __future__ import annotations

import pytest
from app.auth.passwords import hash_password, password_needs_rehash, verify_password


def test_passwords_are_salted_and_verified_with_argon2id() -> None:
    password = "correct horse battery staple"

    first_hash = hash_password(password)
    second_hash = hash_password(password)

    assert first_hash.startswith("$argon2id$")
    assert second_hash.startswith("$argon2id$")
    assert first_hash != second_hash
    assert verify_password(first_hash, password)
    assert verify_password(second_hash, password)
    assert not verify_password(first_hash, "incorrect password")


def test_current_password_hash_does_not_need_rehash() -> None:
    password_hash = hash_password("a local administrator password")

    assert not password_needs_rehash(password_hash)


def test_password_calculations_are_bounded_across_login_bursts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from concurrent.futures import ThreadPoolExecutor
    from threading import Lock
    from time import sleep

    from app.auth import passwords

    active = 0
    peak = 0
    lock = Lock()

    def verify(_encoded: str, _plain: str) -> bool:
        nonlocal active, peak
        with lock:
            active += 1
            peak = max(peak, active)
        try:
            sleep(0.01)
            return True
        finally:
            with lock:
                active -= 1

    from types import SimpleNamespace

    monkeypatch.setattr(passwords, "_PASSWORD_HASHER", SimpleNamespace(verify=verify))
    with ThreadPoolExecutor(max_workers=16) as executor:
        assert all(
            executor.map(
                lambda _: passwords.verify_password("encoded", "plain"), range(16)
            )
        )
    assert peak == 2
