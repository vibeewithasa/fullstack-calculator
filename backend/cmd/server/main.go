// Command server runs the calculator API.
package main

import (
	"cmp"
	"log"
	"net/http"
	"os"
	"time"

	"fullstack-calculator/backend/internal/httpapi"
)

const defaultAddr = "127.0.0.1:8080"

func newServer(addr string) *http.Server {
	return &http.Server{
		Addr:              cmp.Or(addr, defaultAddr),
		Handler:           httpapi.NewHandler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
}

func main() {
	server := newServer(os.Getenv("ADDR"))
	log.Printf("calculator API listening on http://%s", server.Addr)
	log.Fatal(server.ListenAndServe())
}
