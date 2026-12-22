package solution

import "testing"

func TestLong(t *testing.T) {
	if Third([]int{1, 2, 3}) != 3 {
		t.Fatal("wrong")
	}
}

func TestShort(t *testing.T) {
	Third([]int{1})
}
