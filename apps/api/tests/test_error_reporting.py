from app.shared.config import Settings
from app.shared.error_reporting import configure_error_reporting, scrub_event


def test_reporting_stays_off_without_a_dsn():
    assert configure_error_reporting(Settings(sentry_dsn=None)) is False


def test_scrub_event_removes_credentials_and_bodies():
    event = {
        "request": {
            "headers": {"Authorization": "x", "Cookie": "y", "Accept": "json"},
            "data": {"password": "p"},
            "cookies": {"s": "1"},
        }
    }
    scrubbed = scrub_event(event)
    headers = scrubbed["request"]["headers"]
    assert headers["Authorization"] == "[removed]"
    assert headers["Cookie"] == "[removed]"
    assert headers["Accept"] == "json"
    assert "data" not in scrubbed["request"]
    assert "cookies" not in scrubbed["request"]


def test_scrub_event_tolerates_events_without_a_request():
    assert scrub_event({"message": "boom"}) == {"message": "boom"}
