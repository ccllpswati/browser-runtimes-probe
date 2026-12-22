package shop_test

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"example.com/shop"
)

func TestMain(m *testing.M) {
	fmt.Println("setting up")
	code := m.Run()
	fmt.Println("tearing down")
	os.Exit(code)
}

func TestTotal(t *testing.T) {
	t.Parallel()
	var c shop.Cart
	if _, err := c.Total(); !errors.Is(err, shop.ErrEmpty) {
		t.Fatalf("got %v", err)
	}
	c.Add(shop.Item{Name: "pen", Paise: 1050})
	c.Add(shop.Item{Name: "book", Paise: 24900})
	if got, _ := c.Total(); got != "Rs 259.50" {
		t.Fatalf("got %q", got)
	}
}

func TestFiles(t *testing.T) {
	p := filepath.Join(t.TempDir(), "receipt.txt")
	if err := os.WriteFile(p, []byte("paid"), 0o644); err != nil {
		t.Fatal(err)
	}
	if b, err := os.ReadFile(p); err != nil || string(b) != "paid" {
		t.Fatal(string(b), err)
	}
}
