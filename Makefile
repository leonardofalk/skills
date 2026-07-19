.PHONY: validate install

validate:
	./scripts/validate-plugins.sh

install:
	git config core.hooksPath scripts/hooks
	chmod +x scripts/hooks/pre-commit scripts/validate-plugins.sh
