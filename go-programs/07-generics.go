package main

import (
	"cmp"
	"fmt"
	"maps"
	"slices"
)

type Tree[K cmp.Ordered, V any] struct {
	key         K
	value       V
	left, right *Tree[K, V]
}

func (t *Tree[K, V]) Put(k K, v V) *Tree[K, V] {
	switch {
	case t == nil:
		return &Tree[K, V]{key: k, value: v}
	case k < t.key:
		t.left = t.left.Put(k, v)
	case k > t.key:
		t.right = t.right.Put(k, v)
	default:
		t.value = v
	}
	return t
}

func (t *Tree[K, V]) All(yield func(K, V) bool) bool {
	return t == nil || t.left.All(yield) && yield(t.key, t.value) && t.right.All(yield)
}

func Map[T, U any](in []T, f func(T) U) []U {
	out := make([]U, len(in))
	for i, x := range in {
		out[i] = f(x)
	}
	return out
}

func main() {
	var t *Tree[string, int]
	for i, w := range []string{"pear", "apple", "zebra", "apple"} {
		t = t.Put(w, i)
	}
	for k, v := range func(y func(string, int) bool) { t.All(y) } {
		fmt.Println(k, v)
	}
	fmt.Println(Map([]int{1, 2, 3}, func(n int) string { return fmt.Sprint(n * n) }))
	fmt.Println(slices.Sorted(maps.Keys(map[string]bool{"b": true, "a": false})))
}
