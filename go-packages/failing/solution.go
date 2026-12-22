package solution

func Max(nums []int) int {
	best := 0
	for _, n := range nums {
		if n > best {
			best = n
		}
	}
	return best
}
