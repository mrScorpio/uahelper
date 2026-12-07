package httpapi

import (
	"net/http"

	"github.com/mrscorpio/uahelper/configs"
	"github.com/mrscorpio/uahelper/internal/trend"
	"github.com/mrscorpio/uahelper/internal/ui"
)

type API struct {
	Cfg *configs.Config
}

func New(cfg *configs.Config) *API {
	return &API{Cfg: cfg}
}

func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()

	legSel := make(map[string]bool) // для отключения позиций легенды в трендах
	mux.Handle("/echart/", trend.View(ui.TrendData, ui.PrevHour, legSel))

	return mux
}
