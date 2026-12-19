package main

import (
	"fmt"
	"sync"
	"time"
)

type Limiter struct {
	mu     sync.Mutex
	limit  int
	window time.Duration
	calls  map[string][]time.Time
}

func (l *Limiter) Allow(client string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	recent := l.calls[client]
	for len(recent) > 0 && now.Sub(recent[0]) >= l.window {
		recent = recent[1:]
	}
	ok := len(recent) < l.limit
	if ok {
		recent = append(recent, now)
	}
	l.calls[client] = recent
	return ok
}

func main() {
	l := &Limiter{limit: 2, window: time.Second, calls: map[string][]time.Time{}}
	start := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	for _, ms := range []int{0, 300, 900, 1000, 1200, 1300} {
		at := start.Add(time.Duration(ms) * time.Millisecond)
		fmt.Println(at.Format("15:04:05.000"), l.Allow("acme", at))
	}
}
