package main

import (
	"fmt"

	"example.com/shop"
)

func main() {
	var c shop.Cart
	c.Add(shop.Item{Name: "pen", Paise: 1050})
	fmt.Println(c.Total())
}
