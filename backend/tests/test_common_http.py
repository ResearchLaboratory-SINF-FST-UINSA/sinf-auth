"""Test untuk app/common/http.py — parsing body JSON yang aman."""
from app.common.http import response_excerpt, safe_json, safe_json_dict


class _FakeResponse:
    def __init__(self, payload=None, text=""):
        self._payload = payload
        self.text = text

    def json(self):
        if self._payload is None:
            raise ValueError("Expecting value: line 1 column 1 (char 0)")
        return self._payload


def test_safe_json_mengembalikan_default_saat_body_kosong():
    assert safe_json(_FakeResponse()) == {}
    assert safe_json(_FakeResponse(), default=None) is None
    assert safe_json_dict(_FakeResponse()) == {}


def test_safe_json_mengembalikan_payload_valid():
    assert safe_json(_FakeResponse({"ok": True})) == {"ok": True}
    assert safe_json_dict(_FakeResponse({"ok": True})) == {"ok": True}


def test_safe_json_dict_menjamin_dict():
    # Body berupa list tidak boleh dianggap dict.
    assert safe_json_dict(_FakeResponse([1, 2, 3])) == {}


def test_response_excerpt_dipotong():
    assert response_excerpt(_FakeResponse(text="  " + "a" * 500 + "\n")) == "a" * 200
