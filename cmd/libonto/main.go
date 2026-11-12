// Command libonto is the game as a native library, for a desktop client
// (clients/godot) to link in and play in-process, without a server. Build
// it with 'make libonto': a .dylib on macOS, a .so on Linux, a .dll on
// Windows, with a C header beside it.
//
// Every function returns a C string the caller frees with OntoFree: JSON,
// either the game's state (the same as the browser gets) or {"error": ...}.
// A process plays one game at a time.
//
//	OntoOpen(dir)   open the traveller kept in folder dir (a new one, the
//	                first time), keeping everything there; returns
//	                {"traveller": id}
//	OntoState()     the state now
//	OntoRun(line)   play a line, as typed at the game's prompt; returns the
//	                state, with what the line did as its "response"
//	OntoClose()     keep the game and close it; returns {}
//	OntoFree(s)     free a string the library returned
package main

/*
#include <stdlib.h>
*/
import "C"

import (
	"unsafe"
)

func main() {}

// The functions only turn C strings into Go ones and back; the library's
// work is in library.go.

// OntoOpen opens the traveller kept in folder dir (a new one, the first time).
//
//export OntoOpen
func OntoOpen(dir *C.char) *C.char { return C.CString(string(lib.open(C.GoString(dir)))) }

// OntoState is the open game's state.
//
//export OntoState
func OntoState() *C.char { return C.CString(string(lib.state())) }

// OntoRun plays a line in the open game, returning its state.
//
//export OntoRun
func OntoRun(line *C.char) *C.char { return C.CString(string(lib.run(C.GoString(line)))) }

// OntoClose keeps the open game and closes it.
//
//export OntoClose
func OntoClose() *C.char { return C.CString(string(lib.close())) }

// OntoFree frees a string the library returned.
//
//export OntoFree
func OntoFree(s *C.char) { C.free(unsafe.Pointer(s)) }
