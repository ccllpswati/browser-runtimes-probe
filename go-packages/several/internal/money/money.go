package money

import "fmt"

func Format(paise int) string { return fmt.Sprintf("Rs %d.%02d", paise/100, paise%100) }
