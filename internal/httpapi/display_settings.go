package httpapi

import (
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"sync"
)

const maxDisplayFields = 100

type displayPosition struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type displaySettings struct {
	Indices         []int             `json:"indices"`
	Positions       []displayPosition `json:"positions"`
	GaugeIndices    []int             `json:"gaugeIndices"`
	ProgressIndices []int             `json:"progressIndices"`
}

type displaySettingsStore struct {
	mu       sync.RWMutex
	filename string
	settings displaySettings
}

func newDisplaySettingsStore(filename string) *displaySettingsStore {
	store := &displaySettingsStore{filename: filename, settings: defaultDisplaySettings()}
	data, err := os.ReadFile(filename)
	if err == nil {
		var saved displaySettings
		if json.Unmarshal(data, &saved) == nil && validateDisplaySettings(saved) == nil {
			store.settings = saved
		}
	}
	return store
}

func defaultDisplaySettings() displaySettings {
	settings := displaySettings{
		Indices:   make([]int, 10),
		Positions: make([]displayPosition, 10),
	}
	for i := range settings.Indices {
		settings.Indices[i] = i
		settings.Positions[i] = displayPosition{X: 0.025, Y: 0.025 + float64(i)*0.09}
	}
	return settings
}

func validateDisplaySettings(settings displaySettings) error {
	if len(settings.Indices) == 0 || len(settings.Indices) > maxDisplayFields || len(settings.Indices) != len(settings.Positions) {
		return errors.New("indices and positions must contain the same number of 1 to 100 fields")
	}
	for _, index := range settings.Indices {
		if index < 0 {
			return errors.New("tag indices must be non-negative")
		}
	}
	if len(settings.GaugeIndices) > maxDisplayFields {
		return errors.New("gauge indices must contain at most 100 items")
	}
	if len(settings.ProgressIndices) > maxDisplayFields {
		return errors.New("progress indices must contain at most 100 items")
	}
	for _, index := range settings.ProgressIndices {
		if index < 0 {
			return errors.New("progress tag indices must be non-negative")
		}
	}
	for _, index := range settings.GaugeIndices {
		if index < 0 {
			return errors.New("gauge indices must be non-negative")
		}
	}
	for _, position := range settings.Positions {
		if math.IsNaN(position.X) || math.IsNaN(position.Y) || math.IsInf(position.X, 0) || math.IsInf(position.Y, 0) || position.X < 0 || position.X > 1 || position.Y < 0 || position.Y > 1 {
			return errors.New("field positions must be between 0 and 1")
		}
	}
	return nil
}

func (s *displaySettingsStore) get() displaySettings {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneDisplaySettings(s.settings)
}

func (s *displaySettingsStore) save(settings displaySettings) error {
	if err := validateDisplaySettings(settings); err != nil {
		return err
	}
	data, err := json.MarshalIndent(settings, "", "  ")
	if err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	tmp, err := os.CreateTemp(filepath.Dir(s.filename), ".display-settings-*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, s.filename); err != nil {
		return err
	}
	s.settings = cloneDisplaySettings(settings)
	return nil
}

func cloneDisplaySettings(settings displaySettings) displaySettings {
	return displaySettings{
		Indices:         append([]int(nil), settings.Indices...),
		Positions:       append([]displayPosition(nil), settings.Positions...),
		GaugeIndices:    append([]int(nil), settings.GaugeIndices...),
		ProgressIndices: append([]int(nil), settings.ProgressIndices...),
	}
}
