package main

import "fmt"

func islands(grid []string) int {
	seen := map[[2]int]bool{}
	var visit func(r, c int)
	visit = func(r, c int) {
		at := [2]int{r, c}
		if r < 0 || c < 0 || r == len(grid) || c == len(grid[r]) || grid[r][c] == '.' || seen[at] {
			return
		}
		seen[at] = true
		visit(r+1, c)
		visit(r-1, c)
		visit(r, c+1)
		visit(r, c-1)
	}
	n := 0
	for r := range grid {
		for c := range grid[r] {
			if grid[r][c] == '#' && !seen[[2]int{r, c}] {
				n++
				visit(r, c)
			}
		}
	}
	return n
}

func main() { fmt.Println(islands([]string{"##..#", "#...#", "..#..", "...##"})) }
