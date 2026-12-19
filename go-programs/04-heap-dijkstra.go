package main

import (
	"container/heap"
	"fmt"
	"math"
)

type edge struct{ to, cost int }
type queue []edge

func (q queue) Len() int           { return len(q) }
func (q queue) Less(i, j int) bool { return q[i].cost < q[j].cost }
func (q queue) Swap(i, j int)      { q[i], q[j] = q[j], q[i] }
func (q *queue) Push(x any)        { *q = append(*q, x.(edge)) }
func (q *queue) Pop() any {
	old := *q
	x := old[len(old)-1]
	*q = old[:len(old)-1]
	return x
}

func main() {
	graph := map[int][]edge{0: {{1, 4}, {2, 1}}, 2: {{1, 2}, {3, 7}}, 1: {{3, 1}}}
	dist := []int{0, math.MaxInt, math.MaxInt, math.MaxInt, math.MaxInt}
	q := &queue{{0, 0}}
	for q.Len() > 0 {
		at := heap.Pop(q).(edge)
		if at.cost > dist[at.to] {
			continue
		}
		for _, e := range graph[at.to] {
			if d := at.cost + e.cost; d < dist[e.to] {
				dist[e.to] = d
				heap.Push(q, edge{e.to, d})
			}
		}
	}
	fmt.Println(dist)
}
