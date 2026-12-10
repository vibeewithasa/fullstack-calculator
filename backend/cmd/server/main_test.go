package main

import "testing"

func TestNewServer(t *testing.T) {
	server := newServer("")
	if server.Addr != "127.0.0.1:8080" {
		t.Errorf("default address = %q, want loopback port 8080", server.Addr)
	}
	if server.ReadHeaderTimeout == 0 || server.ReadTimeout == 0 || server.WriteTimeout == 0 || server.IdleTimeout == 0 {
		t.Error("every server timeout must be set")
	}
	if got := newServer("127.0.0.1:9000").Addr; got != "127.0.0.1:9000" {
		t.Errorf("address override = %q", got)
	}
}
