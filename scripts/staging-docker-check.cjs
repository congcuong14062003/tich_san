const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { local, config, compose, run, docker } = require("./staging.cjs");
async function main() {
  await config();
  const ids = (await compose(["ps", "--all", "--quiet"], { capture: true }))
    .trim()
    .split(/\s+/);
  assert.ok(ids.length >= 7);
  const containers = JSON.parse(
    await run(docker, ["inspect", ...ids], { capture: true }),
  );
  const byService = Object.fromEntries(
    containers.map((container) => [
      container.Config.Labels["com.docker.compose.service"],
      container,
    ]),
  );
  for (const name of ["api", "web"]) {
    const container = byService[name];
    assert.equal(container.State.Status, "running");
    assert.equal(container.State.Health.Status, "healthy");
    assert.equal(container.Config.User, "node");
    assert.ok(container.HostConfig.CapDrop.includes("ALL"));
    assert.ok(
      container.HostConfig.SecurityOpt.includes("no-new-privileges:true"),
    );
    assert.equal(container.HostConfig.Init, true);
    assert.ok(container.HostConfig.Memory > 0);
    assert.ok(container.HostConfig.NanoCpus > 0);
    assert.equal(
      Object.keys(container.HostConfig.PortBindings || {}).length,
      0,
    );
  }
  assert.equal(
    Object.keys(byService.postgres.HostConfig.PortBindings || {}).length,
    0,
  );
  assert.ok(
    byService.postgres.Mounts.some(
      (mount) =>
        mount.Type === "volume" && mount.Name.startsWith("tichsan_staging_"),
    ),
  );
  for (const name of ["migrate", "permissions"]) {
    assert.equal(byService[name].State.Status, "exited");
    assert.equal(byService[name].State.ExitCode, 0);
  }
  for (const [target, port] of [
    ["80/tcp", "8080"],
    ["443/tcp", "8443"],
  ]) {
    assert.deepEqual(byService.nginx.HostConfig.PortBindings[target], [
      { HostIp: "127.0.0.1", HostPort: port },
    ]);
  }
  assert.equal(
    byService.api.Mounts.filter((mount) =>
      mount.Destination.startsWith("/certs"),
    ).length,
    1,
  );
  assert.ok(
    byService.api.Mounts.some(
      (mount) => mount.Destination === "/certs/ca.pem" && !mount.RW,
    ),
  );
  const report = {
    at: new Date().toISOString(),
    nonRootApplications: true,
    appCapabilitiesDropped: true,
    noNewPrivileges: true,
    resourceLimits: true,
    privateDatabasePort: true,
    loopbackOnlyIngress: true,
    persistentDatabaseVolume: true,
    successfulMigrationAndPermissions: true,
    containers: containers.map((container) => ({
      service: container.Config.Labels["com.docker.compose.service"],
      imageId: container.Image,
      status: container.State.Status,
      health: container.State.Health?.Status ?? null,
      user: container.Config.User || "image default",
      memoryLimitBytes: container.HostConfig.Memory,
      cpuLimit: container.HostConfig.NanoCpus / 1e9,
    })),
  };
  await fs.mkdir(path.join(local, "results"), { recursive: true });
  await fs.writeFile(
    path.join(local, "results/docker.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(
    "Docker isolation, permissions, lifecycle, ports and resource limits verified for 7 staging services.",
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
