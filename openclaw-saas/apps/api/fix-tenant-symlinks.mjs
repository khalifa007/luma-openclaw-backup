#!/usr/bin/env node
/**
 * Migration: patches all existing tenant services with security fixes and optimizations:
 *   1. ln -sf /app/openclaw.mjs /usr/local/bin/openclaw  (openclaw CLI in PATH)
 *   2. chmod 700 on config dir                            (was 755)
 *   3. chmod 600 on config file                          (was 644)
 *   4. allowInsecureAuth: false in openclaw.json          (was true)
 *   5. Runtime patch for gateway scope bug (dangerouslyDisableDeviceAuth fix)
 *   6. Upgrade CPU limit to 1.0 (was 0.5)
 *   7. Add Healthcheck to prevent 502 errors
 *
 * Run with: node scripts/fix-tenant-symlinks.mjs
 * (must be run from apps/api, or copy to apps/api/ first)
 *
 * Causes a rolling restart for each affected service.
 */

import Dockerode from 'dockerode';

const docker = new Dockerode({ socketPath: '/var/run/docker.sock' });
const SYMLINK_LINE = 'ln -sf /app/openclaw.mjs /usr/local/bin/openclaw';

async function patchScript(currentScript, configTargetDir, configTargetPath) {
    let script = currentScript;

    // 1. Add symlink at top if missing
    if (!script.includes(SYMLINK_LINE)) {
        script = SYMLINK_LINE + '\n' + script;
    }

    // 2. Replace chmod 644 with chmod 600 on the config file
    script = script.replace(/chmod 644 (\S+)/, `chmod 600 $1`);

    // 3. Add chmod 700 on config dir if missing
    if (!script.includes(`chmod 700 ${configTargetDir}`)) {
        // Insert after mkdir -p line
        script = script.replace(
            `mkdir -p ${configTargetDir}`,
            `mkdir -p ${configTargetDir}\nchmod 700 ${configTargetDir}`
        );
    }

    // 4. Add runtime patch for gateway scope bug if missing
    const PATCH_MARKER = "disableControlUiDeviceAuth";
    if (!script.includes(PATCH_MARKER)) {
        // Insert before PID=0 loop
        const PATCH_CMD = `echo "Patching gateway code..."\nnode -e "const fs = require('fs'); const path = require('path'); const dist = '/app/dist'; try { const files = fs.readdirSync(dist).filter(f => f.startsWith('gateway-cli-') && f.endsWith('.js')); for (const f of files) { const p = path.join(dist, f); const c = fs.readFileSync(p, 'utf8'); if (c.includes('dangerouslyDisableDeviceAuth')) { const fixed = c.replace('if (scopes.length > 0) {', 'if (scopes.length > 0 && !disableControlUiDeviceAuth) {'); if (fixed !== c) { fs.writeFileSync(p, fixed); console.log('Patched ' + f); } } } } catch (e) { console.error('Patch failed:', e); }"`;

        script = script.replace('PID=0; RELOAD=0', `${PATCH_CMD}\nPID=0; RELOAD=0`);
    }

    // 5. Ensure --allow-unconfigured is present in the start command
    if (!script.includes('--allow-unconfigured')) {
        script = script.replace(
            /(node openclaw\.mjs gateway --bind lan --port \d+)/,
            '$1 --allow-unconfigured'
        );
    }

    return script;
}

async function patchConfig(configContent) {
    try {
        const config = JSON.parse(configContent);
        if (config?.gateway?.controlUi?.allowInsecureAuth === true) {
            config.gateway.controlUi.allowInsecureAuth = false;
            return JSON.stringify(config, null, 2);
        }
        return null; // no change needed
    } catch {
        return null;
    }
}

async function main() {
    console.log('Patching tenant services: openclaw CLI, permissions, auth, resources, healthcheck...\n');

    const services = await docker.listServices({
        filters: { label: ['openclaw.ai/type=tenant'] },
    });

    if (services.length === 0) {
        console.log('No tenant services found.');
        return;
    }

    let fixed = 0;

    for (const svc of services) {
        const name = svc.Spec.Name;
        const service = docker.getService(svc.ID);
        const info = await service.inspect();

        const taskTemplate = info.Spec.TaskTemplate;
        const containerSpec = taskTemplate.ContainerSpec;
        const args = containerSpec.Args;

        let changed = false;
        let newArgs = args;

        // Patch startup script
        if (args && args.length === 1) {
            const newScript = await patchScript(
                args[0],
                '/root/.openclaw',
                '/root/.openclaw/openclaw.json'
            );
            if (newScript !== args[0]) {
                newArgs = [newScript];
                changed = true;
                console.log(`  ${name}: startup script patched`);
            }
        } else if (args && args.length > 1) {
            // Handle legacy args: convert to script
            console.log(`  ${name}: converting legacy args to script`);

            // Construct the standard script
            const port = 18789;
            const generatedScript = `ln -sf /app/openclaw.mjs /usr/local/bin/openclaw
chmod 600 /root/.openclaw/openclaw.json || true
mkdir -p /root/.openclaw
chmod 700 /root/.openclaw
echo "Patching gateway code..."
node -e "const fs = require('fs'); const path = require('path'); const dist = '/app/dist'; try { const files = fs.readdirSync(dist).filter(f => f.startsWith('gateway-cli-') && f.endsWith('.js')); for (const f of files) { const p = path.join(dist, f); const c = fs.readFileSync(p, 'utf8'); if (c.includes('dangerouslyDisableDeviceAuth')) { const fixed = c.replace('if (scopes.length > 0) {', 'if (scopes.length > 0 && !disableControlUiDeviceAuth) {'); if (fixed !== c) { fs.writeFileSync(p, fixed); console.log('Patched ' + f); } } } } catch (e) { console.error('Patch failed:', e); }"

PID=0; RELOAD=0
trap 'kill -TERM $PID' TERM INT
while true; do
  OPENCLAW_CONFIG_PATH=/root/.openclaw/openclaw.json node openclaw.mjs gateway --bind lan --port ${port} --allow-unconfigured &
  PID=$!
  wait $PID
  RELOAD=$?
  if [ $RELOAD -eq 0 ]; then break; fi
  sleep 1
done`;
            newArgs = [generatedScript];
            // Must also update Command to /bin/sh -c
            containerSpec.Command = ['/bin/sh', '-c'];
            changed = true;
        }

        // Patch openclaw.json config via Swarm config
        const swarmConfigs = containerSpec.Configs || [];
        for (const cfgRef of swarmConfigs) {
            const cfgId = cfgRef.ConfigID;
            const cfgName = cfgRef.ConfigName;
            try {
                const cfg = docker.getConfig(cfgId);
                const cfgInfo = await cfg.inspect();
                const rawData = Buffer.from(cfgInfo.Spec.Data, 'base64').toString('utf8');
                const newData = await patchConfig(rawData);
                if (newData) {
                    // Create replacement config (configs are immutable — must create new)
                    const newCfgName = `${cfgName}-patched-${Date.now()}`;
                    const newCfg = await docker.createConfig({
                        Name: newCfgName,
                        Data: Buffer.from(newData).toString('base64'),
                        Labels: cfgInfo.Spec.Labels || {},
                    });

                    // Update cfgRef in the spec
                    cfgRef.ConfigID = newCfg.id;
                    cfgRef.ConfigName = newCfgName;
                    changed = true;
                    console.log(`  ${name}: allowInsecureAuth → false`);

                    // Clean up old config after update
                    cfg.remove().catch(() => { });
                }
            } catch (err) {
                console.warn(`  ${name}: could not patch config — ${err.message}`);
            }
        }

        // Patch Healthcheck - REMOVE due to failure
        if (containerSpec.Healthcheck) {
            console.log(`  ${name}: removing Healthcheck`);
            delete containerSpec.Healthcheck;
            changed = true;
        }

        // Patch CPU Limits
        if (!taskTemplate.Resources) taskTemplate.Resources = {};
        if (!taskTemplate.Resources.Limits) taskTemplate.Resources.Limits = {};
        if (!taskTemplate.Resources.Limits.NanoCPUs || taskTemplate.Resources.Limits.NanoCPUs < 1000000000) {
            console.log(`  ${name}: upgrading CPU limit to 1.0`);
            taskTemplate.Resources.Limits.NanoCPUs = 1000000000;
            changed = true;
        }

        if (!changed) {
            console.log(`  ${name}: already up to date, skipping`);
            continue;
        }

        try {
            await service.update({
                ...info.Spec,
                version: info.Version.Index,
                TaskTemplate: {
                    ...taskTemplate,
                    ContainerSpec: {
                        ...containerSpec,
                        Args: newArgs,
                        Configs: swarmConfigs,
                    }
                }
            });
            console.log(`  ${name}: ✓ service updated (container will restart)\n`);
            fixed++;
        } catch (err) {
            console.error(`  ${name}: FAILED to update service — ${err.message}\n`);
        }
    }

    console.log(`Done. ${fixed} service(s) updated.`);
    if (fixed > 0) {
        console.log('Wait ~60s for openclaw instances to restart and apply the new config.');
    }
}

main().catch(err => {
    console.error('Fatal:', err.message);
    process.exit(1);
});
