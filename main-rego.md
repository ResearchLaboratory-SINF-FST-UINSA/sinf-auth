package main.authz

import rego.v1

default allow := false

# Core authorization rules - allow everything by default for main bundle
allow := true
