package main

import (
	"encoding/json"
	"fmt"
)

type Order struct {
	ID    int      `json:"id"`
	Items []string `json:"items"`
	Note  *string  `json:"note,omitempty"`
	Total float64  `json:"total"`
}

func main() {
	var o Order
	fmt.Println(json.Unmarshal([]byte(`{"id":7,"items":["pen","ink"],"total":12.50}`), &o), o)
	b, err := json.MarshalIndent(map[string]any{"order": o, "ok": true}, "", "  ")
	fmt.Println(string(b), err)
	fmt.Println(json.Unmarshal([]byte(`{"id":"x"}`), &o))
	fmt.Println(json.Unmarshal([]byte(`{"id":1,}`), &o))
}
