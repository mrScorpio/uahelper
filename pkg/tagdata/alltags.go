package tagdata

import (
	"bufio"
	"context"
	"encoding/json"
	"log"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gopcua/opcua"
	"github.com/gopcua/opcua/ua"
)

type UnitData struct {
	Pos []int
	Max float32
	Min float32
}

func NewUnit() *UnitData {
	pos := make([]int, 0)
	return &UnitData{
		Pos: pos,
	}
}

type AllTags struct {
	Tag        []*TagData
	Unit       map[string]*UnitData
	Descr      map[string]string
	Ccs        map[int]*CycleData
	MinCycle   int
	Tt         []time.Time
	TripTM     time.Time
	TripTag    string
	TagCfgList []string
	SubPrmsReq []*ua.MonitoredItemCreateRequest `json:"-"` // список подписки на параметры
	Mu         sync.RWMutex                     `json:"-"`
}

func (at *AllTags) NewTag(name string, dscr string, cycle int) *TagData {
	if at.Tag[0] == nil {
		at.Descr = make(map[string]string)
		//at.Tm = make([]string, 0, 6666)
		at.Tt = make([]time.Time, 0, 6666)
	}
	//t := make([]string, 0, 6)
	//y := make([]opts.LineData, 0, 6666)
	v := make([]float32, 0, 6666)
	cfg := make([]float32, len(at.TagCfgList)-1)
	at.Descr[name] = dscr
	at.Mu.Lock()
	defer at.Mu.Unlock()
	return &TagData{
		Name: name,
		Dscr: dscr,
		Cfg:  cfg,
		//T:       t,
		V:       v,
		CycleMs: cycle,
	}
}

func (at *AllTags) AddV(i int, v float32) {
	if v > 66666.66666 {
		v = 0.0
	}
	if v < -66666.66666 {
		v = 0.0
	}
	at.Mu.Lock()
	at.Tag[i].V = append(at.Tag[i].V, v)
	defer at.Mu.Unlock()
	//	at.Tag[i].T = append(at.Tag[i].T, t)
	unit := at.Tag[i].Unit
	if len(at.Tag[i].V) == 1 {
		at.Tag[i].Max = v
	}

	if at.Tag[i].Min == 0.0 {
		at.Tag[i].Min = at.Tag[i].Max

		if at.Unit[unit].Min == 0.0 {
			at.Unit[unit].Min = at.Unit[unit].Max
		}
	}

	if v > at.Tag[i].Max {
		at.Tag[i].Max = v
		if at.Tag[i].Max > at.Unit[unit].Max {
			at.Unit[unit].Max = at.Tag[i].Max
		}
	}

	if v < at.Tag[i].Min {
		at.Tag[i].Min = v
		if at.Tag[i].Min < at.Unit[unit].Min {
			at.Unit[unit].Min = at.Tag[i].Min
		}
	}
}

func (at *AllTags) AddPreV(i int) {
	lastV := len(at.Tag[i].V) - 1
	if lastV < 0 {
		at.AddV(i, 0.0)
	} else {
		at.AddV(i, at.Tag[i].V[lastV])
	}
}

func (at *AllTags) ChgLastV(i int, v float32) {
	lastV := len(at.Tag[i].V) - 1
	at.Mu.Lock()
	at.Tag[i].V[lastV] = v

	unit := at.Tag[i].Unit

	if v > at.Tag[i].Max {
		at.Tag[i].Max = v
		if at.Tag[i].Max > at.Unit[unit].Max {
			at.Unit[unit].Max = at.Tag[i].Max
		}
	}

	if v < at.Tag[i].Min {
		at.Tag[i].Min = v
		if at.Tag[i].Min < at.Unit[unit].Min {
			at.Unit[unit].Min = at.Tag[i].Min
		}
	}
	at.Mu.Unlock()
}

func (at *AllTags) Clean() {
	at.Mu.Lock()
	for i := range at.Tag {
		if len(at.Tag[i].V) > 22222 {
			at.Tag[i].V = at.Tag[i].V[len(at.Tag[i].V)-22222:]
		}
	}

	if len(at.Tt) > 22222 {
		at.Tt = at.Tt[len(at.Tt)-22222:]
	}
	at.Mu.Unlock()
}

func (at *AllTags) CleanAll() {
	at.Mu.Lock()
	for i := range at.Tag {
		at.Tag[i].V = make([]float32, 0, 6666)
	}

	at.Tt = make([]time.Time, 0, 6666)

	at.Mu.Unlock()
}

func (at *AllTags) AddT(newT time.Time, w bool) bool {
	cut := false
	at.Mu.Lock()
	defer at.Mu.Unlock()
	at.Tt = append(at.Tt, newT)
	if newT.Sub(at.Tt[0]) > time.Duration(66*time.Minute) && !w {
		for i := range at.Tag {
			if len(at.Tag[i].V) > 666 {
				at.Tag[i].V = at.Tag[i].V[666:]
			}
		}
		if len(at.Tt) > 666 {
			at.Tt = at.Tt[666:]
			cut = true
		}
	}
	return cut
}

func (d *AllTags) ReadOpcTagList(ctx context.Context, cl []*opcua.Client) ([]string, error) {
	if cl[0] == nil {
		return nil, nil
	}

	d.TagCfgList = []string{"AH", "AH2", "AL", "AL2", "HYST", "TF", "WH", "WL", "YMAX", "YMIN", "SIGN_CHECK"}

	tagname := []string{}
	cycle := []int{}

	tagfile, err := os.Open("tags")
	if err != nil {
		return nil, err
	}

	scanner := bufio.NewScanner(tagfile)

	d.Ccs = make(map[int]*CycleData)
	nextCycle := 222
	d.MinCycle = 666
	maxCycle := 6
	i := 0

	preTag := "ns=1;s=APPLICATION."
	preTagSub := preTag
	postTag := ".OUT.VALUE"

	if len(cl) > 1 {
		if cl[1] != nil {
			if cl[1].State() == opcua.Connected {
				preTag = "ns=2;s=Application.GVL_"
				postTag = ".FACT_VALUE"
			}
		}
	}
	d.SubPrmsReq = make([]*ua.MonitoredItemCreateRequest, 0)
	for scanner.Scan() {
		if scanner.Err() != nil {
			return nil, scanner.Err()
		}
		c, err := strconv.Atoi(strings.TrimSuffix(scanner.Text(), ":"))
		if err != nil {
			nextTag := scanner.Text()
			tagname = append(tagname, nextTag)
			cycle = append(cycle, nextCycle)

			if strings.Contains(nextTag, "BZK") && len(cl) > 1 {
				err := d.Ccs[nextCycle].AddTag("ns=2;s=Application.NVL_" + nextTag + postTag)
				if err != nil {
					return nil, err
				}
				i++
				continue
			}

			if strings.Contains(nextTag, "MODBUS") {
				err := d.Ccs[nextCycle].AddTag(preTag + nextTag)
				if err != nil {
					return nil, err
				}
				i++
				continue
			}

			err := d.Ccs[nextCycle].AddTag(preTag + nextTag + postTag)
			if err != nil {
				return nil, err
			}
			err = d.AddPrmsSub(preTagSub+nextTag, i)
			if err != nil {
				return nil, err
			}

			i++
		} else {
			nextCycle = c
			d.Ccs[nextCycle] = NewCycle()
			d.Ccs[nextCycle].FirstPos = i
			if c < d.MinCycle {
				d.MinCycle = c
			}
			if c > maxCycle {
				maxCycle = c
			}
		}
	}
	tagfile.Close()

	err = d.AddSub(ctx, cl)
	if err != nil {
		return nil, err
	}

	id := make([]*ua.NodeID, len(tagname))
	uid := make([]*ua.NodeID, len(tagname))
	node := make([]*opcua.Node, len(tagname))

	unitsToRead := make([]ua.ReadValueID, len(tagname))
	unitsToReadp := make([]*ua.ReadValueID, len(tagname))

	newTags := false
	if len(d.Tag) != len(tagname) {
		d.Tag = make([]*TagData, len(tagname))
		newTags = true
	}

	for i, v := range tagname {

		id[i], err = ua.ParseNodeID("ns=1;s=APPLICATION." + v)
		if err != nil {
			log.Fatalf("invalid node id: %v", err)
			return nil, err
		}

		uid[i], err = ua.ParseNodeID("ns=1;s=APPLICATION." + v + ".OUT.VALUE.100")
		if strings.Contains(v, "MODBUS") {
			uid[i], err = ua.ParseNodeID("ns=1;s=APPLICATION." + v + ".100")
		}
		if err != nil {
			log.Fatalf("invalid node id: %v", err)
			return nil, err
		}

		if newTags {
			node[i] = cl[0].Node(id[i])
			descr, err := node[i].Description(ctx)
			if err != nil {
				log.Fatalf("try read node %s: %v", id[i], err)
				return nil, err
			}

			fullTag := strings.Split(v, ".")
			//if len(fullTag) > 1 {
			d.Tag[i] = d.NewTag(fullTag[len(fullTag)-1], descr.Text, cycle[i])
			//} else {
			//	d.Tag[i] = d.NewTag(v, descr.Text, cycle[i])
			//}
		}

		unitsToRead[i].NodeID = uid[i]
		unitsToReadp[i] = &unitsToRead[i]

	}

	reqUnits := &ua.ReadRequest{
		MaxAge:      2000,
		NodesToRead: unitsToReadp,
	}

	var resp *ua.ReadResponse

	if newTags {
		resp, err = cl[0].Read(ctx, reqUnits)
		if err != nil {
			log.Fatal(err)
		}

		d.Unit = make(map[string]*UnitData)

		for i, v := range resp.Results {
			key := v.Value.String()
			if key == "°С" {
				key = "°C"
			}
			d.Tag[i].Unit = key
			_, ok := d.Unit[key]
			if !ok {
				d.Unit[key] = NewUnit()
			}
			d.Unit[key].Pos = append(d.Unit[key].Pos, i)
		}
	}

	return tagname, nil
}

func (at *AllTags) ChangeId() error {
	for j := range at.Ccs {
		firstPos := at.Ccs[j].FirstPos
		for i := range at.Ccs[j].ReqTags {
			ids := "ns=2;s=Application.GVL_AI." + at.Tag[firstPos+i].Name + ".OUT.VALUE"
			id, err := ua.ParseNodeID(ids)
			if err != nil {
				return err
			}
			at.Ccs[j].ReqTags[i] = &ua.ReadValueID{NodeID: id}
		}
	}
	return nil
}

func (at *AllTags) GetTagNum() int {
	return len(at.Tag)
}

func (at *AllTags) CopyData(mul int) (*AllTags, error) {
	d := new(AllTags)
	at.Mu.RLock()
	data, err := json.MarshalIndent(at, "", "  ")
	at.Mu.RUnlock()
	if err != nil {
		return nil, err
	}
	err = json.Unmarshal(data, d)
	if err != nil {
		return nil, err
	}
	d.CleanAll()
	for i, v := range at.Tag {
		for j := 0; j < len(v.V)-mul; j = j + mul {
			d.Tag[i].V = append(d.Tag[i].V, v.V[j])
		}
	}
	for j := 0; j < len(at.Tt)-mul; j = j + mul {
		d.Tt = append(d.Tt, at.Tt[j])
	}
	return d, nil
}

func (at *AllTags) AddPrmsSub(tagname string, ainum int) error {
	for i, v := range at.TagCfgList {
		confId, err := ua.ParseNodeID(tagname + ".CONFIG." + v)
		if err != nil {
			return err
		}
		at.SubPrmsReq = append(at.SubPrmsReq, opcua.NewMonitoredItemCreateRequestWithDefaults(confId, ua.AttributeIDValue, uint32(ainum*len(at.TagCfgList)+i)))
	}
	return nil
}

func (at *AllTags) AddSub(ctx context.Context, cl []*opcua.Client) error {
	chkCh := make(chan *opcua.PublishNotificationData)

	sub, err := cl[0].Subscribe(ctx, &opcua.SubscriptionParameters{Interval: 6 * time.Second}, chkCh)
	if err != nil {
		return err
	}

	res, err := sub.Monitor(ctx, ua.TimestampsToReturnServer, at.SubPrmsReq...)

	if err != nil {
		return err
	}
	if res.Results[0].StatusCode != ua.StatusOK {
		return res.Results[0].StatusCode
	}

	go func() {
		init := false
		initCnt := 1
		for {
			select {
			case <-ctx.Done():
				sub.Cancel(ctx)
				return
			case res := <-chkCh:
				if res.Error != nil {
					log.Println(res.Error)
					continue
				}
				switch x := res.Value.(type) {
				case *ua.DataChangeNotification:
					for _, item := range x.MonitoredItems {
						tagInd := int(item.ClientHandle / uint32(len(at.TagCfgList)))
						prmInd := int(item.ClientHandle)
						if prmInd > len(at.TagCfgList)-1 {
							prmInd = int(item.ClientHandle) % len(at.TagCfgList)
						}

						if prmInd == len(at.TagCfgList)-1 {
							v := item.Value.Value.Value().(byte)
							if init && at.Tag[tagInd].SignChk != v {
								log.Println(at.Tag[tagInd].Name, at.TagCfgList[prmInd], "was changed from", at.Tag[tagInd].SignChk, "to", v)
							}

							at.Tag[tagInd].SignChk = v
						} else {
							v := item.Value.Value.Value().(float32)
							if init && at.Tag[tagInd].Cfg[prmInd] != v {
								log.Println(at.Tag[tagInd].Name, at.TagCfgList[prmInd], "was changed from", at.Tag[tagInd].Cfg[prmInd], "to", v)
							}

							at.Tag[tagInd].Cfg[prmInd] = v
						}

						if initCnt < len(at.SubPrmsReq) {
							initCnt++
						} else {
							init = true
						}

					}
				}
			}
		}
	}()

	return nil
}
