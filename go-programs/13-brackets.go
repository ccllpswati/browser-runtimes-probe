package main

import (
	"bufio"
	"fmt"
	"os"
)

func balanced(s string) bool {
	pair := map[rune]rune{')': '(', ']': '[', '}': '{'}
	var stack []rune
	for _, c := range s {
		switch c {
		case '(', '[', '{':
			stack = append(stack, c)
		case ')', ']', '}':
			if len(stack) == 0 || stack[len(stack)-1] != pair[c] {
				return false
			}
			stack = stack[:len(stack)-1]
		}
	}
	return len(stack) == 0
}

func main() {
	in := bufio.NewReader(os.Stdin)
	var n int
	fmt.Fscan(in, &n)
	for range n {
		var s string
		fmt.Fscan(in, &s)
		fmt.Println(s, balanced(s))
	}
}
