import type { EnvironmentSummary } from "@mosoo/contracts/environment";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Cpu } from "lucide-react";
import { useState } from "react";

import { createEnvironment } from "@/domains/environment/api/environment-client";
import { EnvironmentCliCallout } from "@/domains/environment/components/environment-cli-callout";
import { environmentKeys } from "@/domains/environment/query/environment-queries";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Button } from "@/shared/ui/button";

import { isTruthy } from "../../../shared/lib/truthiness";
import { EnvironmentForm } from "./environment-form";
import { createEnvironmentDraft, toCreateEnvironmentInput } from "./environment-form-model";

/**
 * Buckyball template for DSA hardware development
 */
const BUCKYBALL_ENV_TEMPLATE = {
  name: "buckyball-nix",
  description: "Nix flake + buckyball toolchain + bbdev for DSA hardware development",
  networkPolicy: "limited" as const,
  allowMcpServers: true,
  allowPackageManagers: true,
  allowedHostsText: "github.com, nix-community.cachix.org, cache.nixos.org",
  packages: [
    { manager: null as const, packagesText: "" },
  ],
  setupScript: `#!/bin/bash
set -euo pipefail

# Install Nix (single-user)
if ! command -v nix-env &> /dev/null; then
  curl -L https://nixos.org/nix/install | sh -s -- --no-daemon
  . "$HOME/.nix-profile/etc/profile.d/nix.sh"
fi

# Clone buckyball if not exists
if [ ! -d "buckyball" ]; then
  git clone https://github.com/ZhangAobo/buckyball.git --depth 1
fi

cd buckyball

# Build dependencies
nix develop --command true

# Pre-compile Chisel libraries (background)
nix develop --command sbt compile &

echo "Buckyball environment ready"`,
  envVars: [],
};

export function CreateEnvironmentDialog({
  onCreated,
  onOpenChange,
  open,
  appId,
}: {
  onCreated?: (environment: EnvironmentSummary) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  appId: string;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => createEnvironmentDraft());
  const [error, setError] = useState<string | null>(null);
  const createMutation = useMutation({
    mutationFn: createEnvironment,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: environmentKeys.list(appId),
      });
    },
  });

  async function handleCreate() {
    setError(null);

    try {
      const created = await createMutation.mutateAsync(toCreateEnvironmentInput(appId, draft));
      setDraft(createEnvironmentDraft());
      onCreated?.(created);
      onOpenChange(false);
    } catch (caughtError) {
      setError(
        caughtError instanceof Error ? caughtError.message : "Failed to create environment.",
      );
    }
  }

  function applyBuckyballTemplate() {
    setDraft({
      allowMcpServers: BUCKYBALL_ENV_TEMPLATE.allowMcpServers,
      allowPackageManagers: BUCKYBALL_ENV_TEMPLATE.allowPackageManagers,
      allowedHostsText: BUCKYBALL_ENV_TEMPLATE.allowedHostsText,
      description: BUCKYBALL_ENV_TEMPLATE.description,
      envVars: [],
      name: BUCKYBALL_ENV_TEMPLATE.name,
      networkPolicy: BUCKYBALL_ENV_TEMPLATE.networkPolicy,
      packages: BUCKYBALL_ENV_TEMPLATE.packages.map((p) => ({
        id: crypto.randomUUID?.() ?? `pkg-${Date.now()}`,
        manager: p.manager,
        packagesText: p.packagesText,
      })),
      setupScript: BUCKYBALL_ENV_TEMPLATE.setupScript,
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !createMutation.isPending) {
          setDraft(createEnvironmentDraft());
          setError(null);
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Create environment</DialogTitle>
          <DialogDescription>
            Define a reusable runtime container template for new sessions.
          </DialogDescription>
        </DialogHeader>

        <EnvironmentCliCallout />

        <div className="flex gap-2">
          <Button
            onClick={applyBuckyballTemplate}
            type="button"
            variant="outline"
            size="sm"
          >
            <Cpu className="size-4 mr-1.5" />
            Buckyball DSA Template
          </Button>
        </div>

        {isTruthy(error) ? (
          <div className="border-destructive/30 bg-destructive/10 text-destructive rounded-md border px-3 py-2 text-[13px]">
            {error}
          </div>
        ) : null}

        <EnvironmentForm
          disabled={createMutation.isPending}
          draft={draft}
          onCancel={() => {
            onOpenChange(false);
          }}
          onChange={setDraft}
          onSubmit={() => void handleCreate()}
          submitLabel={createMutation.isPending ? "Creating…" : "Create environment"}
        />
      </DialogContent>
    </Dialog>
  );
}
