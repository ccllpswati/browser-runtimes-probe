package main

import (
	"reflect"
	"testing"
)

func TestTwoSum(t *testing.T) {
	cases := []struct {
		name   string
		nums   []int
		target int
		want   []int
	}{
		{"first pair", []int{2, 7, 11, 15}, 9, []int{0, 1}},
		{"same number twice", []int{3, 3}, 6, []int{0, 1}},
		{"none", []int{1, 2}, 9, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := TwoSum(c.nums, c.target); !reflect.DeepEqual(got, c.want) {
				t.Errorf("TwoSum(%v, %d) = %v, want %v", c.nums, c.target, got, c.want)
			}
		})
	}
}

// not a test: TestLower has a lower-case letter after Test
func Testing() {}

/* func TestCommented(t *testing.T) { t.Fatal("in a comment") } */
var _ = "func TestQuoted(t *testing.T) {"
