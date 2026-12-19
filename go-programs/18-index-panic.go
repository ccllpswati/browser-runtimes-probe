package main

import "fmt"

func last(xs []int) int {
	return xs[len(xs)]
}

func main() {
	fmt.Println("before")
	fmt.Println(last([]int{1, 2, 3}))
}
