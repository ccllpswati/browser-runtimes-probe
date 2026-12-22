package solution

func Wait() { <-make(chan int) }
