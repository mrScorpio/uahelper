package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/mrscorpio/uahelper/configs"
	"github.com/mrscorpio/uahelper/pkg/tagdata"
)

func TestTagEndpoints(t *testing.T) {
	data := &tagdata.AllTags{Tag: []*tagdata.TagData{
		{Name: "temperature", Dscr: "Temperature", Unit: "C", V: []float32{12.5, 13.5}},
		{Name: "pressure", V: []float32{}},
	}}
	handler := New(&configs.Config{}, data).Handler()

	list := httptest.NewRecorder()
	handler.ServeHTTP(list, httptest.NewRequest(http.MethodGet, "/api/tags", nil))
	if list.Code != http.StatusOK {
		t.Fatalf("GET /api/tags status = %d, want %d", list.Code, http.StatusOK)
	}
	var tags []tagInfo
	if err := json.Unmarshal(list.Body.Bytes(), &tags); err != nil {
		t.Fatal(err)
	}
	if len(tags) != 2 || tags[0].Index != 0 || tags[0].Name != "temperature" {
		t.Fatalf("unexpected tags response: %+v", tags)
	}

	reading := httptest.NewRecorder()
	handler.ServeHTTP(reading, httptest.NewRequest(http.MethodGet, "/api/tags/0", nil))
	if reading.Code != http.StatusOK {
		t.Fatalf("GET /api/tags/0 status = %d, want %d", reading.Code, http.StatusOK)
	}
	var got tagReading
	if err := json.Unmarshal(reading.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Value == nil || *got.Value != 13.5 {
		t.Fatalf("value = %v, want last V value 13.5", got.Value)
	}

	name := httptest.NewRecorder()
	handler.ServeHTTP(name, httptest.NewRequest(http.MethodGet, "/api/tags/0/name", nil))
	if name.Code != http.StatusOK {
		t.Fatalf("GET /api/tags/0/name status = %d, want %d", name.Code, http.StatusOK)
	}
	var gotName struct {
		Name string `json:"name"`
	}
	if err := json.Unmarshal(name.Body.Bytes(), &gotName); err != nil {
		t.Fatal(err)
	}
	if gotName.Name != "temperature" {
		t.Fatalf("name = %q, want %q", gotName.Name, "temperature")
	}

	empty := httptest.NewRecorder()
	handler.ServeHTTP(empty, httptest.NewRequest(http.MethodGet, "/api/tags/1", nil))
	if empty.Code != http.StatusOK {
		t.Fatalf("empty tag status = %d, want %d", empty.Code, http.StatusOK)
	}
	got = tagReading{}
	if err := json.Unmarshal(empty.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Value != nil {
		t.Fatalf("empty tag value = %v, want null", *got.Value)
	}

	invalid := httptest.NewRecorder()
	handler.ServeHTTP(invalid, httptest.NewRequest(http.MethodGet, "/api/tags/-1", nil))
	if invalid.Code != http.StatusBadRequest {
		t.Fatalf("negative index status = %d, want %d", invalid.Code, http.StatusBadRequest)
	}

	missing := httptest.NewRecorder()
	handler.ServeHTTP(missing, httptest.NewRequest(http.MethodGet, "/api/tags/2", nil))
	if missing.Code != http.StatusNotFound {
		t.Fatalf("missing index status = %d, want %d", missing.Code, http.StatusNotFound)
	}
}
