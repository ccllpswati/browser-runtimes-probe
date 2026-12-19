package main

import (
	"fmt"
	"sync"
)

func generate(n int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for i := range n {
			out <- i
		}
	}()
	return out
}

func merge(in ...<-chan int) <-chan int {
	out := make(chan int)
	var wg sync.WaitGroup
	for _, c := range in {
		wg.Go(func() {
			for x := range c {
				out <- x
			}
		})
	}
	go func() { wg.Wait(); close(out) }()
	return out
}

func main() {
	sum, n := 0, 0
	for x := range merge(generate(1000), generate(2000), generate(3000)) {
		sum += x
		n++
	}
	fmt.Println(n, sum)
}
