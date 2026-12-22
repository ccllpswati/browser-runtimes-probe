package solution

import "testing"

func check(t *testing.T, nums []int, want int) {
	t.Helper()
	if got := Max(nums); got != want {
		t.Errorf("Max(%v) = %d, want %d", nums, got, want)
	}
}

func TestPositive(t *testing.T) { check(t, []int{1, 5, 3}, 5) }
func TestNegative(t *testing.T) {
	check(t, []int{-4, -2, -9}, -2)
	t.Log("this still runs")
}
func TestLater(t *testing.T) { t.Skip("not today") }
