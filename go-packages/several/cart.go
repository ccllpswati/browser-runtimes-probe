package shop

import (
	"errors"

	"example.com/shop/internal/money"
)

var ErrEmpty = errors.New("the cart is empty")

type Cart struct{ items []Item }

func (c *Cart) Add(i Item) { c.items = append(c.items, i) }

func (c *Cart) Total() (string, error) {
	if len(c.items) == 0 {
		return "", ErrEmpty
	}
	sum := 0
	for _, i := range c.items {
		sum += i.Paise
	}
	return money.Format(sum), nil
}
