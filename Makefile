.PHONY: validate install test

validate:
	./scripts/validate-plugins.sh

test:
	node --test --experimental-test-coverage \
	  --test-coverage-include='plugins/newton/scripts/lib/**' \
	  --test-coverage-lines=95 --test-coverage-functions=95 \
	  "plugins/newton/tests/*.test.ts"

install:
	git config core.hooksPath scripts/hooks
	chmod +x scripts/hooks/pre-commit scripts/validate-plugins.sh
