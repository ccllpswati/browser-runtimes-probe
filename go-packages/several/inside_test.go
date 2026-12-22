package shop

import "testing"

func TestInside(t *testing.T) {
	c := Cart{items: []Item{{"pen", 5}}}
	if len(c.items) != 1 {
		t.Fatal("no items")
	}
}
