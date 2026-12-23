package httpapi

import (
	"encoding/json"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/mrscorpio/uahelper/configs"
	"github.com/mrscorpio/uahelper/internal/trend"
	"github.com/mrscorpio/uahelper/internal/ui"
	"github.com/mrscorpio/uahelper/pkg/tagdata"
)

type API struct {
	Cfg      *configs.Config
	Data     *tagdata.AllTags
	Settings *displaySettingsStore
}

func New(cfg *configs.Config, data *tagdata.AllTags) *API {
	return &API{Cfg: cfg, Data: data, Settings: newDisplaySettingsStore("display-settings.json")}
}

func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()
	legSel := make(map[string]bool)
	mux.Handle("/echart/", trend.View(ui.TrendData, ui.PrevHour, legSel))
	mux.HandleFunc("GET /api/tags", a.listTags)
	mux.HandleFunc("GET /api/tags/{index}", a.tagValue)
	mux.HandleFunc("GET /api/tags/{index}/name", a.tagName)
	mux.HandleFunc("GET /api/display-settings", a.getDisplaySettings)
	mux.HandleFunc("PUT /api/display-settings", a.updateDisplaySettings)

	origins := make(map[string]bool)
	for _, origin := range strings.Split(os.Getenv("FRONTEND_ORIGINS"), ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			origins[origin] = true
		}
	}
	if len(origins) == 0 {
		origins["http://localhost:3000"] = true
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origins[origin] {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Methods", "GET, PUT, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func (a *API) getDisplaySettings(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, a.Settings.get())
}

func (a *API) updateDisplaySettings(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 64*1024)
	var settings displaySettings
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&settings); err != nil {
		http.Error(w, "invalid display settings", http.StatusBadRequest)
		return
	}
	if err := validateDisplaySettings(settings); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err := a.Settings.save(settings); err != nil {
		http.Error(w, "failed to save display settings", http.StatusInternalServerError)
		return
	}
	writeJSON(w, settings)
}

type tagInfo struct {
	Index int    `json:"index"`
	Name  string `json:"name"`
	Descr string `json:"description"`
	Unit  string `json:"unit"`
}

type tagReading struct {
	Index int      `json:"index"`
	Name  string   `json:"name"`
	Value *float32 `json:"value"`
	Unit  string   `json:"unit"`
	Max   *float32 `json:"max"`
	Min   *float32 `json:"min"`
	HH    *float32 `json:"hh"`
	LL    *float32 `json:"ll"`
	H     *float32 `json:"h"`
	L     *float32 `json:"l"`
}

func (a *API) listTags(w http.ResponseWriter, r *http.Request) {
	if a.Data == nil {
		http.Error(w, "tag data unavailable", http.StatusServiceUnavailable)
		return
	}
	a.Data.Mu.RLock()
	tags := make([]tagInfo, 0, len(a.Data.Tag))
	for i, tag := range a.Data.Tag {
		if tag != nil {
			tags = append(tags, tagInfo{Index: i, Name: tag.Name, Descr: tag.Dscr, Unit: tag.Unit})
		}
	}
	a.Data.Mu.RUnlock()
	writeJSON(w, tags)
}

func (a *API) tagValue(w http.ResponseWriter, r *http.Request) {
	index, err := strconv.Atoi(r.PathValue("index"))
	if err != nil || index < 0 {
		http.Error(w, "invalid tag index", http.StatusBadRequest)
		return
	}
	if a.Data == nil {
		http.Error(w, "tag data unavailable", http.StatusServiceUnavailable)
		return
	}
	a.Data.Mu.RLock()
	if index >= len(a.Data.Tag) || a.Data.Tag[index] == nil {
		a.Data.Mu.RUnlock()
		http.Error(w, "tag not found", http.StatusNotFound)
		return
	}
	tag := a.Data.Tag[index]
	reading := tagReading{Index: index, Name: tag.Name, Unit: tag.Unit}
	if len(tag.Cfg) > 8 {
		max := tag.Cfg[8]
		reading.Max = &max
	}
	if len(tag.Cfg) > 9 {
		min := tag.Cfg[9]
		reading.Min = &min
	}
	if len(tag.Cfg) > 0 {
		hh := tag.Cfg[0]
		reading.HH = &hh
	}
	if len(tag.Cfg) > 2 {
		ll := tag.Cfg[2]
		reading.LL = &ll
	}
	if len(tag.Cfg) > 6 {
		h := tag.Cfg[6]
		reading.H = &h
	}
	if len(tag.Cfg) > 7 {
		l := tag.Cfg[7]
		reading.L = &l
	}
	if len(tag.V) > 0 {
		value := tag.V[len(tag.V)-1]
		reading.Value = &value
	}
	a.Data.Mu.RUnlock()
	writeJSON(w, reading)
}

func (a *API) tagName(w http.ResponseWriter, r *http.Request) {
	index, err := strconv.Atoi(r.PathValue("index"))
	if err != nil || index < 0 {
		http.Error(w, "invalid tag index", http.StatusBadRequest)
		return
	}
	if a.Data == nil {
		http.Error(w, "tag data unavailable", http.StatusServiceUnavailable)
		return
	}
	a.Data.Mu.RLock()
	if index >= len(a.Data.Tag) || a.Data.Tag[index] == nil {
		a.Data.Mu.RUnlock()
		http.Error(w, "tag not found", http.StatusNotFound)
		return
	}
	name := a.Data.Tag[index].Name
	a.Data.Mu.RUnlock()
	writeJSON(w, struct {
		Name string `json:"name"`
	}{Name: name})
}

func writeJSON(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(value); err != nil {
		http.Error(w, "failed to encode response", http.StatusInternalServerError)
	}
}
