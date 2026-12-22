package server

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRecorder(t *testing.T) {
	w := httptest.NewRecorder()
	Routes().ServeHTTP(w, httptest.NewRequest("GET", "/hello/asha", nil))
	if w.Code != 200 || w.Body.String() != "{\"hello\":\"asha\"}\n" {
		t.Fatalf("%d %q", w.Code, w.Body.String())
	}
	if w = httptest.NewRecorder(); true {
		Routes().ServeHTTP(w, httptest.NewRequest("POST", "/hello/asha", nil))
	}
	if w.Code != http.StatusMethodNotAllowed {
		t.Fatalf("got %d", w.Code)
	}
}

func TestServer(t *testing.T) {
	s := httptest.NewServer(Routes())
	defer s.Close()
	res, err := s.Client().Get(s.URL + "/hello/ravi")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if b, _ := io.ReadAll(res.Body); string(b) != "{\"hello\":\"ravi\"}\n" {
		t.Fatalf("got %q", b)
	}
}
