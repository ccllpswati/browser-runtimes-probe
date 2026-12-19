package main

import (
	"errors"
	"fmt"
	"strconv"
)

var ErrFunds = errors.New("insufficient funds")

type LimitError struct{ Limit int }

func (e *LimitError) Error() string { return "over the limit of " + strconv.Itoa(e.Limit) }

func withdraw(balance, n int) (int, error) {
	if n > 100 {
		return balance, fmt.Errorf("withdraw %d: %w", n, &LimitError{100})
	}
	if n > balance {
		return balance, fmt.Errorf("withdraw %d: %w", n, ErrFunds)
	}
	return balance - n, nil
}

func main() {
	defer func() { fmt.Println("recovered:", recover()) }()
	for _, n := range []int{30, 80, 500} {
		left, err := withdraw(50, n)
		var limit *LimitError
		fmt.Println(left, err, errors.Is(err, ErrFunds), errors.As(err, &limit))
	}
	_, err := strconv.Atoi("12a")
	fmt.Println(err)
	var m map[string]int
	m["x"] = 1
}
