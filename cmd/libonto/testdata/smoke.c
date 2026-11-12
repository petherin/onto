// A smoke test of libonto from C, as a desktop client links it: open a game
// in a folder, play a line, read the state, close it ('make libonto-test').
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "libonto.h"

static int expect(char *got, const char *want, const char *what) {
	int ok = strstr(got, want) != NULL;
	printf("%s %s\n", ok ? "ok  " : "FAIL", what);
	if (!ok) printf("     wanted %s in: %.300s\n", want, got);
	OntoFree(got);
	return ok;
}

int main(void) {
	char dir[] = "/tmp/libonto-smoke-XXXXXX";
	if (!mkdtemp(dir)) { perror("mkdtemp"); return 2; }
	int ok = 1;
	ok &= expect(OntoOpen(dir), "\"traveller\"", "opens a traveller");
	ok &= expect(OntoRun("shift"), "\"Quantum\":\"Q1\"", "plays a line");
	ok &= expect(OntoState(), "\"Quantum\":\"Q1\"", "reads the state");
	ok &= expect(OntoClose(), "{}", "closes the game");
	ok &= expect(OntoRun("shift"), "\"error\"", "refuses a closed game");
	return ok ? 0 : 1;
}
