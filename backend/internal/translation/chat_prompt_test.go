package translation

import "testing"

func TestDefaultMaxTokensScalesWithItemCount(t *testing.T) {
	cases := []struct {
		itemCount int
		want      int
	}{
		{itemCount: 0, want: 1024},
		{itemCount: 2, want: 1536},
	}
	for _, tc := range cases {
		if got := DefaultMaxTokens(tc.itemCount); got != tc.want {
			t.Errorf("DefaultMaxTokens(%d) = %d, want %d", tc.itemCount, got, tc.want)
		}
	}
}
