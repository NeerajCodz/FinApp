---
"@finapp/ui": patch
---

Isolate the existing legacy transaction minor coercion in a package-internal dependency-free leaf so account balance and home projections no longer import the receipt form runtime. Preserve the old exported binding and balance calculation semantics.
