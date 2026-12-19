package main

import (
	"container/list"
	"fmt"
)

type entry struct{ key, value int }

type LRU struct {
	size  int
	order *list.List
	items map[int]*list.Element
}

func New(size int) *LRU { return &LRU{size, list.New(), map[int]*list.Element{}} }

func (c *LRU) Get(key int) int {
	if e, ok := c.items[key]; ok {
		c.order.MoveToFront(e)
		return e.Value.(*entry).value
	}
	return -1
}

func (c *LRU) Put(key, value int) {
	if e, ok := c.items[key]; ok {
		e.Value.(*entry).value = value
		c.order.MoveToFront(e)
		return
	}
	if c.order.Len() == c.size {
		last := c.order.Back()
		delete(c.items, last.Value.(*entry).key)
		c.order.Remove(last)
	}
	c.items[key] = c.order.PushFront(&entry{key, value})
}

func main() {
	c := New(2)
	c.Put(1, 1)
	c.Put(2, 2)
	fmt.Println(c.Get(1))
	c.Put(3, 3)
	fmt.Println(c.Get(2), c.Get(3), c.Get(1))
}
