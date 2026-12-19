package main

import (
	"fmt"
	"os"
	"regexp"
	"strings"
	"text/tabwriter"
	"unicode/utf8"
)

func main() {
	re := regexp.MustCompile(`(\w+)@(\w+)\.com`)
	fmt.Println(re.FindAllStringSubmatch("a@x.com, b@y.com", -1))
	fmt.Println(re.ReplaceAllString("a@x.com", "$2:$1"))
	s := "नमस्ते, 世界"
	fmt.Println(len(s), utf8.RuneCountInString(s), strings.ToUpper("straße"), strings.Repeat("=", 5))
	fmt.Printf("%q %v %+v %T %08.3f %x\n", s, struct{ A, B int }{1, 2}, struct{ A int }{1}, re, 3.14159, "hi")
	t := tabwriter.NewWriter(os.Stdout, 0, 4, 2, ' ', 0)
	fmt.Fprintln(t, "name\tqty")
	fmt.Fprintln(t, "notebook\t12")
	t.Flush()
}
