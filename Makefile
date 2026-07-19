.PHONY: validate install-hooks

validate:
	./scripts/validate-plugins.sh

install-hooks:
	git config core.hooksPath scripts/hooks
	chmod +x scripts/hooks/pre-commit scripts/validate-plugins.sh
