const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// Polyfill for roundRect if not available
if (!ctx.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function(x, y, w, h, r) {
        if (typeof r === 'number') r = [r, r, r, r];
        const [tl, tr, br, bl] = r;
        this.moveTo(x + tl, y);
        this.lineTo(x + w - tr, y);
        this.quadraticCurveTo(x + w, y, x + w, y + tr);
        this.lineTo(x + w, y + h - br);
        this.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
        this.lineTo(x + bl, y + h);
        this.quadraticCurveTo(x, y + h, x, y + h - bl);
        this.lineTo(x, y + tl);
        this.quadraticCurveTo(x, y, x + tl, y);
        this.closePath();
    };
}

// Resize canvas
function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}
resize();
window.addEventListener('resize', resize);

// Game state
let gameRunning = false;
let player, enemies, bullets, pickups, particles;
let wave, kills, lastSpawn, waveEnemies, enemiesRemaining;
let bossActive = false;
let boss = null;
let level = 1;
const WAVES_PER_LEVEL = 5;
let keys = {};
let mouse = { x: 0, y: 0, down: false };
let gamepad = { connected: false, aimAngle: 0, shooting: false, pickup: false };

// Addon definitions
const ADDON_TYPES = {
    damage: { name: 'Damage+', weight: 2, color: '#e74c3c', effect: 'damage', value: 0.25 },
    fireRate: { name: 'Fire Rate+', weight: 1.5, color: '#f39c12', effect: 'fireRate', value: 0.9 },
    multishot: { name: 'Multi-Shot', weight: 4, color: '#9b59b6', effect: 'bullets', value: 1 },
    pierce: { name: 'Pierce', weight: 3, color: '#3498db', effect: 'pierce', value: 1 },
    spread: { name: 'Spread Shot', weight: 2.5, color: '#1abc9c', effect: 'spread', value: 0.1 },
    bigBullet: { name: 'Big Bullets', weight: 3, color: '#e91e63', effect: 'bulletSize', value: 2 },
    vampire: { name: 'Vampire', weight: 5, color: '#8e44ad', effect: 'vampire', value: 0.02 },
    explosive: { name: 'Explosive', weight: 4, color: '#ff5722', effect: 'explosive', value: 1 }
};

// Player setup
function createPlayer() {
    return {
        x: canvas.width / 2,
        y: canvas.height / 2,
        vx: 0,
        vy: 0,
        radius: 15,
        baseSpeed: 5,
        hp: 50,
        maxHp: 50,
        addons: {},
        totalWeight: 0,
        // Gun stats
        damage: 10,
        fireRate: 200,
        lastShot: 0,
        bulletCount: 1,
        pierce: 0,
        spread: 0,
        bulletSize: 5,
        vampire: 0,
        explosive: 0,
        // Recoil
        recoilX: 0,
        recoilY: 0,
        gunKick: 0,
        muzzleFlash: 0
    };
}

function getPlayerSpeed() {
    // Speed decreases with weight, minimum 1
    const weightPenalty = player.totalWeight * 0.05;
    return Math.max(1, player.baseSpeed - weightPenalty);
}

function addAddon(type) {
    const addon = ADDON_TYPES[type];
    if (!addon) return;

    // Add to inventory
    player.addons[type] = (player.addons[type] || 0) + 1;
    player.totalWeight += addon.weight;

    // Apply effect
    switch (addon.effect) {
        case 'damage':
            player.damage *= (1 + addon.value);
            break;
        case 'fireRate':
            player.fireRate *= addon.value;
            break;
        case 'bullets':
            player.bulletCount += addon.value;
            break;
        case 'pierce':
            player.pierce += addon.value;
            break;
        case 'spread':
            player.spread += addon.value;
            break;
        case 'bulletSize':
            player.bulletSize += addon.value;
            break;
        case 'vampire':
            player.vampire += addon.value;
            break;
        case 'explosive':
            player.explosive += addon.value;
            break;
    }

    updateAddonUI();
    updateWeightUI();
}

// Enemy types
const ENEMY_TYPES = {
    grunt: {
        color: '#e74c3c',
        glowColor: '#ff6b6b',
        baseHp: 20,
        baseSpeed: 1.8,
        baseRadius: 14,
        damage: 10,
        spikes: 0,
        unlockLevel: 1
    },
    speeder: {
        color: '#f39c12',
        glowColor: '#f1c40f',
        baseHp: 10,
        baseSpeed: 3.5,
        baseRadius: 10,
        damage: 8,
        spikes: 3,
        unlockLevel: 1
    },
    tank: {
        color: '#8e44ad',
        glowColor: '#9b59b6',
        baseHp: 60,
        baseSpeed: 0.8,
        baseRadius: 24,
        damage: 25,
        spikes: 6,
        unlockLevel: 1
    },
    crawler: {
        color: '#27ae60',
        glowColor: '#2ecc71',
        baseHp: 15,
        baseSpeed: 2.2,
        baseRadius: 12,
        damage: 12,
        spikes: 4,
        legs: true,
        unlockLevel: 1
    },
    // Level 2+ enemies
    charger: {
        color: '#e67e22',
        glowColor: '#f39c12',
        baseHp: 35,
        baseSpeed: 4.5,
        baseRadius: 16,
        damage: 20,
        spikes: 2,
        unlockLevel: 2
    },
    splitter: {
        color: '#1abc9c',
        glowColor: '#2ecc71',
        baseHp: 40,
        baseSpeed: 1.5,
        baseRadius: 20,
        damage: 15,
        spikes: 0,
        splits: true,
        unlockLevel: 2
    },
    // Level 3+ enemies
    shielder: {
        color: '#3498db',
        glowColor: '#5dade2',
        baseHp: 50,
        baseSpeed: 1.2,
        baseRadius: 18,
        damage: 18,
        spikes: 0,
        hasShield: true,
        unlockLevel: 3
    },
    bomber: {
        color: '#ff5722',
        glowColor: '#ff8a65',
        baseHp: 25,
        baseSpeed: 2.0,
        baseRadius: 14,
        damage: 40,
        spikes: 0,
        explodes: true,
        unlockLevel: 3
    },
    // Level 4+ enemies
    ghost: {
        color: '#9b59b6',
        glowColor: '#bb77dd',
        baseHp: 30,
        baseSpeed: 2.5,
        baseRadius: 12,
        damage: 15,
        spikes: 0,
        phases: true,
        unlockLevel: 4
    },
    // Level 5+ enemies
    titan: {
        color: '#c0392b',
        glowColor: '#e74c3c',
        baseHp: 150,
        baseSpeed: 0.6,
        baseRadius: 35,
        damage: 50,
        spikes: 8,
        unlockLevel: 5
    }
};

// Boss creation
function spawnBoss() {
    bossActive = true;
    const bossTypes = ['destroyer', 'hivemind', 'titan'];
    const bossType = bossTypes[(level - 1) % bossTypes.length];

    const baseHp = 3000 + level * 1000;

    boss = {
        x: canvas.width / 2,
        y: -100,
        targetY: 150,
        radius: 60 + level * 5,
        hp: baseHp,
        maxHp: baseHp,
        type: bossType,
        phase: 1,
        attackTimer: 0,
        attackCooldown: 1500,
        lastAttack: Date.now(),
        pulsePhase: 0,
        rotation: 0,
        shields: bossType === 'titan' ? 5 : 0,
        spawnTimer: 0,
        vx: 0,
        vy: 0,
        // New movement variables
        movePattern: 0,
        moveTimer: 0,
        dashTarget: null,
        isDashing: false,
        dashCooldown: 0,
        specialAttackCooldown: 0
    };
}

// Enemies
function spawnEnemy(forceType = null) {
    const side = Math.floor(Math.random() * 4);
    let x, y;

    switch (side) {
        case 0: x = Math.random() * canvas.width; y = -30; break;
        case 1: x = canvas.width + 30; y = Math.random() * canvas.height; break;
        case 2: x = Math.random() * canvas.width; y = canvas.height + 30; break;
        case 3: x = -30; y = Math.random() * canvas.height; break;
    }

    // Get available enemy types based on current level
    const availableTypes = Object.entries(ENEMY_TYPES)
        .filter(([name, type]) => type.unlockLevel <= level)
        .map(([name, type]) => name);

    // Pick enemy type with weighted randomness
    let typeName;
    if (forceType && availableTypes.includes(forceType)) {
        typeName = forceType;
    } else {
        // Weight towards newer enemy types at higher levels
        const weights = availableTypes.map((name, i) => {
            const type = ENEMY_TYPES[name];
            // Newer enemies (higher unlock level) get more weight at higher levels
            const levelBonus = (type.unlockLevel === level) ? 3 : 1;
            // Basic enemies still spawn but less frequently
            const baseWeight = name === 'grunt' ? 3 : (name === 'titan' ? 0.5 : 1);
            return baseWeight * levelBonus;
        });

        const totalWeight = weights.reduce((a, b) => a + b, 0);
        let rand = Math.random() * totalWeight;
        let typeIndex = 0;
        for (let i = 0; i < weights.length; i++) {
            rand -= weights[i];
            if (rand <= 0) { typeIndex = i; break; }
        }
        typeName = availableTypes[typeIndex];
    }

    const type = ENEMY_TYPES[typeName];

    // Scale with both wave AND level
    const hpScale = 1 + wave * 0.3 + level * 0.5;
    const speedScale = 1 + wave * 0.03 + level * 0.08;
    const damageScale = 1 + wave * 0.1 + level * 0.3;

    const enemy = {
        x, y,
        type: typeName,
        radius: type.baseRadius + Math.random() * 4,
        hp: type.baseHp * hpScale,
        maxHp: type.baseHp * hpScale,
        speed: Math.min(type.baseSpeed * speedScale, 6),
        damage: type.damage * damageScale,
        color: type.color,
        glowColor: type.glowColor,
        spikes: type.spikes,
        legs: type.legs || false,
        pulsePhase: Math.random() * Math.PI * 2,
        legPhase: Math.random() * Math.PI * 2,
        // Special abilities
        splits: type.splits || false,
        hasShield: type.hasShield || false,
        shieldHp: type.hasShield ? 30 * level : 0,
        explodes: type.explodes || false,
        phases: type.phases || false,
        phaseTimer: 0,
        isPhased: false
    };

    enemies.push(enemy);
    return enemy;
}

// Spawn smaller enemies when splitter dies
function spawnSplitEnemies(x, y) {
    for (let i = 0; i < 3; i++) {
        const angle = (i / 3) * Math.PI * 2;
        const enemy = {
            x: x + Math.cos(angle) * 20,
            y: y + Math.sin(angle) * 20,
            type: 'splitling',
            radius: 8,
            hp: 10 * level,
            maxHp: 10 * level,
            speed: 2.5 + level * 0.2,
            damage: 8 * level,
            color: '#1abc9c',
            glowColor: '#2ecc71',
            spikes: 0,
            legs: false,
            pulsePhase: Math.random() * Math.PI * 2,
            legPhase: 0
        };
        enemies.push(enemy);
    }
}

// Bullets
function getAimAngle() {
    if (gamepad.connected && gamepad.aiming) {
        return gamepad.aimAngle;
    }
    return Math.atan2(mouse.y - player.y, mouse.x - player.x);
}

// Draw the gun with all its addons
function drawBoss() {
    const pulse = Math.sin(boss.pulsePhase) * 0.1 + 1;
    const x = boss.x;
    const y = boss.y;
    const r = boss.radius;

    // Danger zone indicator
    ctx.fillStyle = 'rgba(255, 0, 0, 0.05)';
    ctx.beginPath();
    ctx.arc(x, y, r * 3, 0, Math.PI * 2);
    ctx.fill();

    // Outer glow
    const glowGradient = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 1.5);
    glowGradient.addColorStop(0, 'rgba(255, 50, 50, 0.3)');
    glowGradient.addColorStop(1, 'rgba(255, 0, 0, 0)');
    ctx.fillStyle = glowGradient;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.5 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Rotating spikes/segments
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(boss.rotation);

    const segments = boss.type === 'titan' ? 8 : boss.type === 'hivemind' ? 12 : 6;
    for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2;
        ctx.fillStyle = boss.type === 'titan' ? '#8e44ad' :
                       boss.type === 'hivemind' ? '#27ae60' : '#c0392b';

        ctx.beginPath();
        ctx.moveTo(Math.cos(angle - 0.2) * r * 0.8, Math.sin(angle - 0.2) * r * 0.8);
        ctx.lineTo(Math.cos(angle) * r * 1.3, Math.sin(angle) * r * 1.3);
        ctx.lineTo(Math.cos(angle + 0.2) * r * 0.8, Math.sin(angle + 0.2) * r * 0.8);
        ctx.closePath();
        ctx.fill();
    }
    ctx.restore();

    // Main body
    const bodyGradient = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    if (boss.type === 'destroyer') {
        bodyGradient.addColorStop(0, '#e74c3c');
        bodyGradient.addColorStop(0.7, '#c0392b');
        bodyGradient.addColorStop(1, '#7f1d1d');
    } else if (boss.type === 'hivemind') {
        bodyGradient.addColorStop(0, '#2ecc71');
        bodyGradient.addColorStop(0.7, '#27ae60');
        bodyGradient.addColorStop(1, '#145a32');
    } else {
        bodyGradient.addColorStop(0, '#9b59b6');
        bodyGradient.addColorStop(0.7, '#8e44ad');
        bodyGradient.addColorStop(1, '#4a235a');
    }
    ctx.fillStyle = bodyGradient;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Inner details based on type
    if (boss.type === 'destroyer') {
        // Angry face
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.arc(x - r * 0.3, y - r * 0.2, r * 0.2, 0, Math.PI * 2);
        ctx.arc(x + r * 0.3, y - r * 0.2, r * 0.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ff0';
        ctx.beginPath();
        ctx.arc(x - r * 0.3, y - r * 0.2, r * 0.12, 0, Math.PI * 2);
        ctx.arc(x + r * 0.3, y - r * 0.2, r * 0.12, 0, Math.PI * 2);
        ctx.fill();

        // Mouth
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x, y + r * 0.2, r * 0.4, 0.2, Math.PI - 0.2);
        ctx.stroke();

    } else if (boss.type === 'hivemind') {
        // Multiple eyes
        for (let i = 0; i < 5; i++) {
            const eyeAngle = (i / 5) * Math.PI * 2 + boss.rotation * 0.5;
            const eyeX = x + Math.cos(eyeAngle) * r * 0.5;
            const eyeY = y + Math.sin(eyeAngle) * r * 0.5;

            ctx.fillStyle = '#000';
            ctx.beginPath();
            ctx.arc(eyeX, eyeY, r * 0.15, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#0f0';
            ctx.beginPath();
            ctx.arc(eyeX, eyeY, r * 0.08, 0, Math.PI * 2);
            ctx.fill();
        }

    } else if (boss.type === 'titan') {
        // Armored look with central eye
        ctx.strokeStyle = '#fff3';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, r * 0.4, 0, Math.PI * 2);
        ctx.stroke();

        // Central eye
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.arc(x, y, r * 0.25, 0, Math.PI * 2);
        ctx.fill();

        const eyeGlow = Math.sin(Date.now() / 100) * 0.3 + 0.7;
        ctx.fillStyle = `rgba(255, 0, 255, ${eyeGlow})`;
        ctx.shadowColor = '#f0f';
        ctx.shadowBlur = 20;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        // Shield indicators
        if (boss.shields > 0) {
            ctx.strokeStyle = '#3498db';
            ctx.lineWidth = 4;
            ctx.setLineDash([10, 5]);
            ctx.beginPath();
            ctx.arc(x, y, r + 15, 0, Math.PI * 2 * (boss.shields / 3));
            ctx.stroke();
            ctx.setLineDash([]);
        }
    }

    // Phase indicator (glowing rings)
    if (boss.phase >= 2) {
        ctx.strokeStyle = `rgba(255, 100, 100, ${0.3 + Math.sin(Date.now() / 100) * 0.2})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, r + 20 + boss.phase * 10, 0, Math.PI * 2);
        ctx.stroke();
    }

    // Health bar at top of screen
    const barWidth = 400;
    const barHeight = 20;
    const barX = canvas.width / 2 - barWidth / 2;
    const barY = 80;
    const hpPercent = boss.hp / boss.maxHp;

    ctx.fillStyle = '#00000088';
    ctx.fillRect(barX - 2, barY - 2, barWidth + 4, barHeight + 4);

    ctx.fillStyle = '#333';
    ctx.fillRect(barX, barY, barWidth, barHeight);

    const hpGradient = ctx.createLinearGradient(barX, barY, barX + barWidth * hpPercent, barY);
    hpGradient.addColorStop(0, '#e74c3c');
    hpGradient.addColorStop(0.5, '#ff6b6b');
    hpGradient.addColorStop(1, '#c0392b');
    ctx.fillStyle = hpGradient;
    ctx.fillRect(barX, barY, barWidth * hpPercent, barHeight);

    // Boss name
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 16px Courier New';
    ctx.textAlign = 'center';
    const bossName = boss.type === 'destroyer' ? 'THE DESTROYER' :
                    boss.type === 'hivemind' ? 'HIVEMIND' : 'TITAN';
    ctx.fillText(`${bossName} - LEVEL ${level}`, canvas.width / 2, barY - 10);
}

function drawGun(x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Apply gun kick (recoil animation)
    const kick = player.gunKick || 0;
    ctx.translate(-kick, 0);

    const addons = player.addons;

    // Base gun dimensions
    let barrelLength = 28;
    let barrelWidth = 7;
    let numBarrels = 1;

    // Modify based on addons
    if (addons.pierce) barrelLength += addons.pierce * 10;
    if (addons.bigBullet) barrelWidth += addons.bigBullet * 2.5;
    if (addons.damage) barrelWidth += addons.damage * 1.5;
    if (addons.multishot) numBarrels = Math.min(1 + addons.multishot, 5);

    // Muzzle flash
    if (player.muzzleFlash > 0.1) {
        const flashSize = 20 + player.bulletSize * 2;
        const gradient = ctx.createRadialGradient(
            8 + barrelLength + 10, 0, 0,
            8 + barrelLength + 10, 0, flashSize * player.muzzleFlash
        );
        gradient.addColorStop(0, 'rgba(255, 255, 200, 0.9)');
        gradient.addColorStop(0.3, 'rgba(255, 200, 100, 0.6)');
        gradient.addColorStop(0.6, 'rgba(255, 100, 50, 0.3)');
        gradient.addColorStop(1, 'rgba(255, 50, 0, 0)');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(8 + barrelLength + 10, 0, flashSize * player.muzzleFlash, 0, Math.PI * 2);
        ctx.fill();
    }

    // Gun body (receiver) - metallic look
    const bodyGradient = ctx.createLinearGradient(-5, -10, -5, 10);
    bodyGradient.addColorStop(0, '#555');
    bodyGradient.addColorStop(0.3, '#333');
    bodyGradient.addColorStop(0.7, '#222');
    bodyGradient.addColorStop(1, '#444');
    ctx.fillStyle = bodyGradient;
    ctx.beginPath();
    ctx.roundRect(-8, -10, 20, 20, 3);
    ctx.fill();

    // Grip with texture
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.roundRect(-4, 6, 10, 14, 2);
    ctx.fill();
    // Grip lines
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-2, 9 + i * 3);
        ctx.lineTo(4, 9 + i * 3);
        ctx.stroke();
    }

    // Draw barrels
    for (let i = 0; i < numBarrels; i++) {
        const offsetY = (i - (numBarrels - 1) / 2) * (barrelWidth + 3);

        // Barrel shadow
        ctx.fillStyle = '#1a1a1a';
        ctx.beginPath();
        ctx.roundRect(10, offsetY - barrelWidth / 2 + 1, barrelLength, barrelWidth, 2);
        ctx.fill();

        // Barrel body - metallic gradient
        const barrelGradient = ctx.createLinearGradient(10, offsetY - barrelWidth / 2, 10, offsetY + barrelWidth / 2);
        barrelGradient.addColorStop(0, '#666');
        barrelGradient.addColorStop(0.2, '#888');
        barrelGradient.addColorStop(0.5, '#555');
        barrelGradient.addColorStop(0.8, '#333');
        barrelGradient.addColorStop(1, '#444');
        ctx.fillStyle = barrelGradient;
        ctx.beginPath();
        ctx.roundRect(10, offsetY - barrelWidth / 2, barrelLength, barrelWidth, 2);
        ctx.fill();

        // Barrel bore (dark hole)
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.arc(10 + barrelLength, offsetY, barrelWidth / 3, 0, Math.PI * 2);
        ctx.fill();

        // Chrome ring at muzzle
        ctx.strokeStyle = '#999';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(10 + barrelLength, offsetY, barrelWidth / 2 + 1, 0, Math.PI * 2);
        ctx.stroke();
    }

    // Rail on top
    ctx.fillStyle = '#444';
    ctx.fillRect(5, -12, 25, 3);
    for (let i = 0; i < 6; i++) {
        ctx.fillStyle = '#555';
        ctx.fillRect(7 + i * 4, -12, 2, 3);
    }

    // Addon visuals

    // Fire rate - glowing vents
    if (addons.fireRate) {
        const heatGlow = 0.3 + Math.sin(Date.now() / 100) * 0.2;
        for (let i = 0; i < Math.min(addons.fireRate, 5); i++) {
            ctx.fillStyle = `rgba(255, 150, 50, ${heatGlow})`;
            ctx.fillRect(14 + i * 5, -8, 3, 5);
            ctx.fillStyle = '#f39c12';
            ctx.fillRect(14 + i * 5, -7, 3, 3);
        }
    }

    // Damage - energy core
    if (addons.damage) {
        const pulseSize = 1 + Math.sin(Date.now() / 80) * 0.2;
        ctx.fillStyle = `rgba(231, 76, 60, 0.3)`;
        ctx.beginPath();
        ctx.arc(0, 0, 12 * pulseSize, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e74c3c';
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fill();
    }

    // Vampire - purple crystal
    if (addons.vampire) {
        const glow = 0.5 + Math.sin(Date.now() / 150) * 0.3;
        ctx.fillStyle = `rgba(142, 68, 173, ${glow})`;
        ctx.beginPath();
        ctx.arc(12, -16 - addons.vampire * 2, 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#8e44ad';
        ctx.beginPath();
        ctx.moveTo(6, -10);
        ctx.lineTo(12, -22 - addons.vampire * 3);
        ctx.lineTo(18, -10);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#a855c9';
        ctx.beginPath();
        ctx.moveTo(10, -10);
        ctx.lineTo(12, -18 - addons.vampire * 2);
        ctx.lineTo(14, -10);
        ctx.closePath();
        ctx.fill();
    }

    // Explosive - grenade launcher attachment
    if (addons.explosive) {
        ctx.fillStyle = '#ff5722';
        ctx.beginPath();
        ctx.roundRect(8, 8, 12 + addons.explosive * 4, 10, 3);
        ctx.fill();
        ctx.fillStyle = '#ff8a50';
        ctx.beginPath();
        ctx.roundRect(8, 8, 12 + addons.explosive * 4, 4, [3, 3, 0, 0]);
        ctx.fill();
        // Warning stripes
        ctx.fillStyle = '#222';
        ctx.fillRect(10, 12, 2, 4);
        ctx.fillRect(14, 12, 2, 4);
    }

    // Spread - shotgun choke
    if (addons.spread) {
        const spreadWidth = 6 + addons.spread * 5;
        ctx.fillStyle = '#1abc9c';
        ctx.beginPath();
        ctx.moveTo(10 + barrelLength - 2, -barrelWidth / 2 - 2);
        ctx.lineTo(10 + barrelLength + 12, -spreadWidth);
        ctx.lineTo(10 + barrelLength + 12, spreadWidth);
        ctx.lineTo(10 + barrelLength - 2, barrelWidth / 2 + 2);
        ctx.closePath();
        ctx.fill();

        // Inner detail
        ctx.fillStyle = '#16a085';
        ctx.beginPath();
        ctx.moveTo(10 + barrelLength + 2, -spreadWidth + 4);
        ctx.lineTo(10 + barrelLength + 10, -spreadWidth + 2);
        ctx.lineTo(10 + barrelLength + 10, spreadWidth - 2);
        ctx.lineTo(10 + barrelLength + 2, spreadWidth - 4);
        ctx.closePath();
        ctx.fill();
    }

    // Scope for pierce
    if (addons.pierce) {
        // Scope body
        ctx.fillStyle = '#2c3e50';
        ctx.beginPath();
        ctx.roundRect(12, -18 - addons.pierce * 2, 20, 8, 2);
        ctx.fill();

        // Lens
        ctx.fillStyle = '#3498db';
        ctx.beginPath();
        ctx.arc(14, -14 - addons.pierce * 2, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#5dade2';
        ctx.beginPath();
        ctx.arc(13, -15 - addons.pierce * 2, 2, 0, Math.PI * 2);
        ctx.fill();

        // Rear lens
        ctx.fillStyle = '#34495e';
        ctx.beginPath();
        ctx.arc(30, -14 - addons.pierce * 2, 3, 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.restore();
}

function shoot() {
    const now = Date.now();
    if (now - player.lastShot < player.fireRate) return;
    player.lastShot = now;

    const angle = getAimAngle();
    const bulletCount = Math.floor(player.bulletCount);

    for (let i = 0; i < bulletCount; i++) {
        let bulletAngle = angle;

        // Apply spread for multiple bullets
        if (bulletCount > 1) {
            const spreadRange = player.spread + (bulletCount - 1) * 0.15;
            bulletAngle = angle - spreadRange / 2 + (spreadRange / (bulletCount - 1)) * i;
        }

        // Add some randomness based on spread stat
        bulletAngle += (Math.random() - 0.5) * player.spread * 0.5;

        bullets.push({
            x: player.x + Math.cos(angle) * 20,
            y: player.y + Math.sin(angle) * 20,
            vx: Math.cos(bulletAngle) * 12,
            vy: Math.sin(bulletAngle) * 12,
            radius: player.bulletSize,
            damage: player.damage,
            pierce: player.pierce,
            pierced: 0,
            explosive: player.explosive
        });
    }

    // Calculate recoil - scales with bullet size and count, reduced by weight
    const baseRecoil = (player.bulletSize / 5) * bulletCount * 2;
    const weightDampening = Math.max(0.2, 1 - player.totalWeight * 0.03);
    const recoilForce = baseRecoil * weightDampening;

    player.recoilX -= Math.cos(angle) * recoilForce;
    player.recoilY -= Math.sin(angle) * recoilForce;

    // Gun kick animation
    player.gunKick = 8 + player.bulletSize;
    player.muzzleFlash = 1;
}

// Pickups
function spawnPickup(x, y) {
    const types = Object.keys(ADDON_TYPES);
    const type = types[Math.floor(Math.random() * types.length)];
    const addon = ADDON_TYPES[type];

    pickups.push({
        x, y,
        radius: 15,
        type,
        color: addon.color,
        name: addon.name,
        weight: addon.weight,
        bobOffset: Math.random() * Math.PI * 2
    });
}

// Particles
function spawnParticles(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 2 + Math.random() * 4;
        particles.push({
            x, y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            radius: 2 + Math.random() * 3,
            color,
            life: 1
        });
    }
}

// Boss update logic
function updateBoss() {
    // Move boss to target position initially
    if (boss.y < boss.targetY) {
        boss.y += 3;
        return; // Don't attack while entering
    }

    boss.rotation += 0.02;
    boss.pulsePhase += 0.1;
    boss.moveTimer++;
    boss.dashCooldown = Math.max(0, boss.dashCooldown - 1);
    boss.specialAttackCooldown = Math.max(0, boss.specialAttackCooldown - 1);

    // Unpredictable movement patterns
    if (boss.isDashing && boss.dashTarget) {
        // Dash towards target
        const dashSpeed = 12;
        const dx = boss.dashTarget.x - boss.x;
        const dy = boss.dashTarget.y - boss.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 20) {
            boss.isDashing = false;
            boss.dashTarget = null;
            // Shockwave on landing
            if (boss.type === 'titan') {
                for (let i = 0; i < 16; i++) {
                    const angle = (i / 16) * Math.PI * 2;
                    spawnBossBullet(boss.x, boss.y, angle, 4);
                }
                spawnParticles(boss.x, boss.y, '#9b59b6', 30);
            }
        } else {
            boss.x += (dx / dist) * dashSpeed;
            boss.y += (dy / dist) * dashSpeed;
        }
    } else {
        // Change movement pattern periodically
        if (boss.moveTimer > 120) {
            boss.moveTimer = 0;
            boss.movePattern = Math.floor(Math.random() * 4);

            // Random chance to dash at player
            if (boss.dashCooldown <= 0 && Math.random() < 0.3 && boss.phase >= 2) {
                boss.isDashing = true;
                boss.dashTarget = { x: player.x, y: Math.min(player.y, canvas.height * 0.6) };
                boss.dashCooldown = 180;
            }
        }

        // Different movement patterns
        const baseSpeed = (1 + level * 0.3) * (1 + (3 - boss.phase) * 0.2);
        switch (boss.movePattern) {
            case 0: // Side to side
                boss.x += Math.sin(Date.now() / 500) * baseSpeed * 2;
                break;
            case 1: // Figure 8
                boss.x += Math.sin(Date.now() / 800) * baseSpeed * 3;
                boss.y = boss.targetY + Math.sin(Date.now() / 400) * 50;
                break;
            case 2: // Chase player horizontally
                const targetX = player.x;
                boss.x += Math.sign(targetX - boss.x) * baseSpeed * 1.5;
                break;
            case 3: // Erratic
                boss.x += (Math.random() - 0.5) * baseSpeed * 4;
                boss.y += (Math.random() - 0.5) * baseSpeed * 2;
                boss.y = Math.max(100, Math.min(canvas.height * 0.5, boss.y));
                break;
        }
    }

    // Keep boss in bounds
    boss.x = Math.max(boss.radius + 20, Math.min(canvas.width - boss.radius - 20, boss.x));
    boss.y = Math.max(boss.radius, Math.min(canvas.height * 0.6, boss.y));

    // Regular attacks
    const now = Date.now();
    if (now - boss.lastAttack > boss.attackCooldown / boss.phase) {
        boss.lastAttack = now;
        bossAttack();
    }

    // Special attacks based on phase
    if (boss.specialAttackCooldown <= 0 && boss.phase >= 2) {
        boss.specialAttackCooldown = 300 - boss.phase * 50;
        bossSpecialAttack();
    }

    // Spawn minions periodically (hivemind boss)
    if (boss.type === 'hivemind') {
        boss.spawnTimer++;
        const spawnRate = 180 - boss.phase * 40;
        if (boss.spawnTimer > spawnRate) {
            boss.spawnTimer = 0;
            spawnEnemy();
            if (boss.phase >= 3) spawnEnemy(); // Double spawn in phase 3
        }
    }

    // Phase changes based on HP
    if (boss.hp < boss.maxHp * 0.3 && boss.phase < 3) {
        boss.phase = 3;
        boss.attackCooldown = 800;
        spawnParticles(boss.x, boss.y, '#ff0000', 40);
        // Rage burst
        for (let i = 0; i < 24; i++) {
            const angle = (i / 24) * Math.PI * 2;
            spawnBossBullet(boss.x, boss.y, angle, 5);
        }
    } else if (boss.hp < boss.maxHp * 0.6 && boss.phase < 2) {
        boss.phase = 2;
        boss.attackCooldown = 1200;
        spawnParticles(boss.x, boss.y, '#ff4444', 25);
    }

    // Boss collision with player
    const dist = Math.hypot(player.x - boss.x, player.y - boss.y);
    if (dist < player.radius + boss.radius) {
        player.hp -= 1;
        updateHpUI();

        const angle = Math.atan2(player.y - boss.y, player.x - boss.x);
        player.recoilX += Math.cos(angle) * 12;
        player.recoilY += Math.sin(angle) * 12;

        if (player.hp <= 0) {
            gameOver();
        }
    }
}

function bossAttack() {
    const angle = Math.atan2(player.y - boss.y, player.x - boss.x);
    const attackVariant = Math.floor(Math.random() * 3);

    switch (boss.type) {
        case 'destroyer':
            if (attackVariant === 0) {
                // Spread shot
                const bulletCount = 5 + boss.phase * 3;
                for (let i = 0; i < bulletCount; i++) {
                    const bulletAngle = angle - 0.6 + (i / (bulletCount - 1)) * 1.2;
                    spawnBossBullet(boss.x, boss.y, bulletAngle, 6 + boss.phase);
                }
            } else if (attackVariant === 1) {
                // Triple burst
                for (let burst = 0; burst < 3; burst++) {
                    setTimeout(() => {
                        if (!boss) return;
                        const burstAngle = Math.atan2(player.y - boss.y, player.x - boss.x);
                        spawnBossBullet(boss.x, boss.y, burstAngle, 8);
                        spawnBossBullet(boss.x, boss.y, burstAngle - 0.2, 8);
                        spawnBossBullet(boss.x, boss.y, burstAngle + 0.2, 8);
                    }, burst * 150);
                }
            } else {
                // Spiral
                for (let i = 0; i < 8; i++) {
                    setTimeout(() => {
                        if (!boss) return;
                        const spiralAngle = angle + (i * 0.4);
                        spawnBossBullet(boss.x, boss.y, spiralAngle, 5);
                        spawnBossBullet(boss.x, boss.y, spiralAngle + Math.PI, 5);
                    }, i * 80);
                }
            }
            break;

        case 'hivemind':
            if (attackVariant === 0) {
                // Homing spores
                for (let i = 0; i < 3 + boss.phase; i++) {
                    const sporeAngle = angle + (Math.random() - 0.5) * 1.5;
                    spawnBossBullet(boss.x, boss.y, sporeAngle, 3 + boss.phase, true);
                }
            } else if (attackVariant === 1) {
                // Spawn burst
                for (let i = 0; i < 2 + boss.phase; i++) {
                    spawnEnemy();
                }
            } else {
                // Poison cloud (slow bullets that linger)
                for (let i = 0; i < 12; i++) {
                    const cloudAngle = (i / 12) * Math.PI * 2;
                    const bullet = spawnBossBullet(boss.x, boss.y, cloudAngle, 2);
                }
            }
            break;

        case 'titan':
            if (attackVariant === 0) {
                // Heavy targeted shot
                for (let i = 0; i < 3; i++) {
                    setTimeout(() => {
                        if (!boss) return;
                        const targetAngle = Math.atan2(player.y - boss.y, player.x - boss.x);
                        spawnBossBullet(boss.x, boss.y, targetAngle, 10, false, true); // Big bullet
                    }, i * 200);
                }
            } else if (attackVariant === 1) {
                // Ring of bullets
                const ringCount = 12 + boss.phase * 4;
                for (let i = 0; i < ringCount; i++) {
                    const ringAngle = (i / ringCount) * Math.PI * 2;
                    spawnBossBullet(boss.x, boss.y, ringAngle, 4);
                }
            } else {
                // Ground pound (if close to player vertically)
                if (boss.dashCooldown <= 0) {
                    boss.isDashing = true;
                    boss.dashTarget = { x: player.x, y: Math.min(player.y - 50, canvas.height * 0.5) };
                    boss.dashCooldown = 240;
                }
            }
            break;
    }
}

function bossSpecialAttack() {
    switch (boss.type) {
        case 'destroyer':
            // Laser beam warning then damage
            // For now, rapid fire burst
            for (let i = 0; i < 20; i++) {
                setTimeout(() => {
                    if (!boss) return;
                    const angle = Math.atan2(player.y - boss.y, player.x - boss.x);
                    spawnBossBullet(boss.x, boss.y, angle + (Math.random() - 0.5) * 0.3, 9);
                }, i * 50);
            }
            break;

        case 'hivemind':
            // Summon elite enemy
            const elite = spawnEnemy('tank');
            if (elite) {
                elite.hp *= 2;
                elite.maxHp *= 2;
                elite.damage *= 1.5;
            }
            break;

        case 'titan':
            // Regenerate a shield
            if (boss.shields < 3) {
                boss.shields++;
                spawnParticles(boss.x, boss.y, '#3498db', 20);
            }
            break;
    }
}

function spawnBossBullet(x, y, angle, speed, homing = false, big = false) {
    const bullet = {
        x, y,
        type: 'bullet',
        radius: big ? 18 : 10,
        hp: big ? 3 : 1,
        maxHp: big ? 3 : 1,
        speed: speed,
        damage: (big ? 12 : 5) + level * 2,
        color: big ? '#ff0000' : '#ff4444',
        glowColor: big ? '#ff4444' : '#ff8888',
        spikes: 0,
        legs: false,
        pulsePhase: 0,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        homing: homing,
        isBullet: true,
        isBig: big
    };
    enemies.push(bullet);
    return bullet;
}

function explode(x, y, damage) {
    const radius = 60;
    spawnParticles(x, y, '#ff5722', 20);

    enemies.forEach(enemy => {
        const dist = Math.hypot(enemy.x - x, enemy.y - y);
        if (dist < radius) {
            enemy.hp -= damage * (1 - dist / radius);
        }
    });
}

// Gamepad support
function pollGamepad() {
    const gamepads = navigator.getGamepads();
    const gp = gamepads[0] || gamepads[1] || gamepads[2] || gamepads[3];

    if (!gp) {
        gamepad.connected = false;
        return;
    }

    gamepad.connected = true;

    // Left stick - movement (axes 0, 1)
    gamepad.moveX = Math.abs(gp.axes[0]) > 0.15 ? gp.axes[0] : 0;
    gamepad.moveY = Math.abs(gp.axes[1]) > 0.15 ? gp.axes[1] : 0;

    // Right stick - aiming (axes 2, 3)
    const aimX = gp.axes[2] || 0;
    const aimY = gp.axes[3] || 0;
    if (Math.abs(aimX) > 0.15 || Math.abs(aimY) > 0.15) {
        gamepad.aimAngle = Math.atan2(aimY, aimX);
        gamepad.aiming = true;
    } else {
        gamepad.aiming = false;
    }

    // Right trigger (6) or A button (0) - shoot
    gamepad.shooting = gp.buttons[7]?.pressed || gp.buttons[0]?.pressed || false;

    // Left trigger (4) or B button (1) - pickup
    const pickupPressed = gp.buttons[6]?.pressed || gp.buttons[1]?.pressed || false;
    gamepad.pickupJustPressed = pickupPressed && !gamepad.pickup;
    gamepad.pickup = pickupPressed;
}

// Game loop
function update() {
    if (!gameRunning) return;

    // Poll gamepad
    pollGamepad();

    // Move player
    const speed = getPlayerSpeed();

    // Keyboard movement
    if (keys['w'] || keys['arrowup']) player.y -= speed;
    if (keys['s'] || keys['arrowdown']) player.y += speed;
    if (keys['a'] || keys['arrowleft']) player.x -= speed;
    if (keys['d'] || keys['arrowright']) player.x += speed;

    // Gamepad movement
    if (gamepad.connected) {
        player.x += gamepad.moveX * speed;
        player.y += gamepad.moveY * speed;
    }

    // Apply and decay recoil
    player.x += player.recoilX;
    player.y += player.recoilY;
    player.recoilX *= 0.85;
    player.recoilY *= 0.85;

    // Decay gun kick and muzzle flash
    player.gunKick *= 0.8;
    player.muzzleFlash *= 0.7;

    // Keep player in bounds
    player.x = Math.max(player.radius, Math.min(canvas.width - player.radius, player.x));
    player.y = Math.max(player.radius, Math.min(canvas.height - player.radius, player.y));

    // Shooting - mouse click OR right stick aiming (twin-stick style)
    if (mouse.down || (gamepad.connected && gamepad.aiming)) shoot();

    // Move bullets
    bullets.forEach((bullet, i) => {
        bullet.x += bullet.vx;
        bullet.y += bullet.vy;

        // Remove if off screen
        if (bullet.x < -50 || bullet.x > canvas.width + 50 ||
            bullet.y < -50 || bullet.y > canvas.height + 50) {
            bullets.splice(i, 1);
        }
    });

    // Move enemies
    enemies.forEach(enemy => {
        // Apply knockback velocity if present
        if (enemy.knockbackX) {
            enemy.x += enemy.knockbackX;
            enemy.y += enemy.knockbackY;
            enemy.knockbackX *= 0.85;
            enemy.knockbackY *= 0.85;
            if (Math.abs(enemy.knockbackX) < 0.1) enemy.knockbackX = 0;
            if (Math.abs(enemy.knockbackY) < 0.1) enemy.knockbackY = 0;
        }

        // Different movement for boss bullets vs regular enemies
        if (enemy.isBullet) {
            if (enemy.homing) {
                // Slowly turn towards player
                const targetAngle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
                const currentAngle = Math.atan2(enemy.vy, enemy.vx);
                const angleDiff = targetAngle - currentAngle;
                const turnSpeed = 0.03;
                const newAngle = currentAngle + Math.sign(angleDiff) * Math.min(Math.abs(angleDiff), turnSpeed);
                enemy.vx = Math.cos(newAngle) * enemy.speed;
                enemy.vy = Math.sin(newAngle) * enemy.speed;
            }
            enemy.x += enemy.vx;
            enemy.y += enemy.vy;

            // Remove if off screen
            if (enemy.x < -50 || enemy.x > canvas.width + 50 ||
                enemy.y < -50 || enemy.y > canvas.height + 50) {
                enemy.hp = 0;
            }
        } else {
            const moveAngle = Math.atan2(player.y - enemy.y, player.x - enemy.x);

            // Ghost enemies phase in and out
            if (enemy.phases) {
                enemy.phaseTimer++;
                if (enemy.phaseTimer > 120) {
                    enemy.isPhased = !enemy.isPhased;
                    enemy.phaseTimer = 0;
                }
            }

            // Move faster when phased
            const speedMult = enemy.isPhased ? 1.5 : 1;
            enemy.x += Math.cos(moveAngle) * enemy.speed * speedMult;
            enemy.y += Math.sin(moveAngle) * enemy.speed * speedMult;
        }

        // Damage player on collision
        const dist = Math.hypot(player.x - enemy.x, player.y - enemy.y);
        if (dist < player.radius + enemy.radius) {
            // Boss bullets do full damage on hit, regular enemies do per-frame damage
            if (enemy.isBullet) {
                player.hp -= enemy.damage;
            } else {
                player.hp -= enemy.damage * 0.02;
            }
            updateHpUI();

            // Calculate angle for knockback
            const hitAngle = Math.atan2(enemy.y - player.y, enemy.x - player.x);

            // Knockback enemy away from player (not for bullets)
            if (!enemy.isBullet) {
                const knockbackForce = 15;
                enemy.knockbackX = Math.cos(hitAngle) * knockbackForce;
                enemy.knockbackY = Math.sin(hitAngle) * knockbackForce;
            } else {
                // Destroy bullet on hit
                enemy.hp = 0;
            }

            // Knockback to player - more from bullets
            const playerKnockback = enemy.isBullet ? 8 : 3;
            player.recoilX -= Math.cos(hitAngle) * playerKnockback;
            player.recoilY -= Math.sin(hitAngle) * playerKnockback;

            spawnParticles(
                (player.x + enemy.x) / 2,
                (player.y + enemy.y) / 2,
                '#ff0000', enemy.isBullet ? 12 : 8
            );

            if (player.hp <= 0) {
                gameOver();
            }
        }
    });

    // Update boss
    if (bossActive && boss) {
        updateBoss();
    }

    // Bullet-enemy collision
    bullets.forEach((bullet, bi) => {
        enemies.forEach((enemy, ei) => {
            // Skip phased enemies
            if (enemy.isPhased) return;

            const dist = Math.hypot(bullet.x - enemy.x, bullet.y - enemy.y);
            if (dist < bullet.radius + enemy.radius) {
                let damageDealt = bullet.damage;

                // Shield absorbs damage first
                if (enemy.shieldHp > 0) {
                    enemy.shieldHp -= damageDealt;
                    spawnParticles(bullet.x, bullet.y, '#3498db', 5);
                    if (enemy.shieldHp <= 0) {
                        enemy.shieldHp = 0;
                        enemy.hasShield = false;
                        spawnParticles(enemy.x, enemy.y, '#3498db', 15);
                    }
                    damageDealt = 0;
                }

                if (damageDealt > 0) {
                    enemy.hp -= damageDealt;
                    spawnParticles(bullet.x, bullet.y, '#4ecca3', 5);
                }

                // Knockback enemy
                if (!enemy.isBullet) {
                    const knockAngle = Math.atan2(enemy.y - bullet.y, enemy.x - bullet.x);
                    enemy.knockbackX = (enemy.knockbackX || 0) + Math.cos(knockAngle) * 5;
                    enemy.knockbackY = (enemy.knockbackY || 0) + Math.sin(knockAngle) * 5;
                }

                // Vampire heal
                if (player.vampire > 0 && damageDealt > 0) {
                    player.hp = Math.min(player.maxHp, player.hp + damageDealt * player.vampire);
                    updateHpUI();
                }

                // Explosive
                if (bullet.explosive > 0) {
                    explode(bullet.x, bullet.y, bullet.damage * 0.5);
                }

                bullet.pierced++;
                if (bullet.pierced > bullet.pierce) {
                    bullets.splice(bi, 1);
                }

                // Enemy death
                if (enemy.hp <= 0) {
                    spawnParticles(enemy.x, enemy.y, enemy.color || '#e74c3c', 15);

                    // Splitter spawns smaller enemies
                    if (enemy.splits) {
                        spawnSplitEnemies(enemy.x, enemy.y);
                    }

                    // Bomber explodes on death
                    if (enemy.explodes) {
                        explode(enemy.x, enemy.y, enemy.damage);
                        // Damage player if close
                        const playerDist = Math.hypot(player.x - enemy.x, player.y - enemy.y);
                        if (playerDist < 80) {
                            player.hp -= enemy.damage * (1 - playerDist / 80) * 0.5;
                            updateHpUI();
                            if (player.hp <= 0) gameOver();
                        }
                    }

                    // Drop pickup (30% chance, not from boss bullets or splitlings)
                    if (!enemy.isBullet && enemy.type !== 'splitling' && Math.random() < 0.3) {
                        spawnPickup(enemy.x, enemy.y);
                    }

                    enemies.splice(ei, 1);
                    if (!enemy.isBullet) {
                        kills++;
                        enemiesRemaining--;
                        document.getElementById('kills').textContent = kills;
                    }
                }
            }
        });

        // Bullet-boss collision
        if (bossActive && boss) {
            const dist = Math.hypot(bullet.x - boss.x, bullet.y - boss.y);
            if (dist < bullet.radius + boss.radius) {
                // Check shields (titan boss)
                if (boss.shields > 0) {
                    boss.shields--;
                    spawnParticles(bullet.x, bullet.y, '#3498db', 10);
                } else {
                    boss.hp -= bullet.damage;
                    spawnParticles(bullet.x, bullet.y, '#ff4444', 5);

                    // Vampire heal
                    if (player.vampire > 0) {
                        player.hp = Math.min(player.maxHp, player.hp + bullet.damage * player.vampire);
                        updateHpUI();
                    }
                }

                // Explosive
                if (bullet.explosive > 0) {
                    boss.hp -= bullet.damage * 0.3;
                    explode(bullet.x, bullet.y, bullet.damage * 0.5);
                }

                bullet.pierced++;
                if (bullet.pierced > bullet.pierce) {
                    bullets.splice(bi, 1);
                }

                // Boss death
                if (boss.hp <= 0) {
                    defeatBoss();
                }
            }
        }
    });

    // Pickup collection (press E or gamepad B/LT near pickup)
    if (keys['e'] || gamepad.pickupJustPressed) {
        pickups.forEach((pickup, i) => {
            const dist = Math.hypot(player.x - pickup.x, player.y - pickup.y);
            if (dist < player.radius + pickup.radius + 20) {
                addAddon(pickup.type);
                spawnParticles(pickup.x, pickup.y, pickup.color, 10);
                pickups.splice(i, 1);
            }
        });
        keys['e'] = false; // Prevent continuous pickup
    }

    // Update particles
    particles.forEach((p, i) => {
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.95;
        p.vy *= 0.95;
        p.life -= 0.02;
        if (p.life <= 0) particles.splice(i, 1);
    });

    // Wave management
    if (enemiesRemaining <= 0 && !bossActive) {
        wave++;
        document.getElementById('wave').textContent = wave;
        startWave();
    }

    // Clean up dead enemies (boss bullets that went off screen)
    enemies = enemies.filter(e => e.hp > 0);

    // Spawn enemies over time
    const now = Date.now();
    if (waveEnemies > 0 && now - lastSpawn > 1000) {
        spawnEnemy();
        waveEnemies--;
        lastSpawn = now;
    }
}

function draw() {
    ctx.fillStyle = '#0a0a0f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Grid
    ctx.strokeStyle = '#151520';
    ctx.lineWidth = 1;
    const gridSize = 50;
    for (let x = 0; x < canvas.width; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
    }

    // Don't draw game elements if game hasn't started
    if (!player) return;

    // Particles (behind everything)
    particles.forEach(p => {
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Pickups
    const time = Date.now() / 1000;
    pickups.forEach(pickup => {
        const bob = Math.sin(time * 3 + pickup.bobOffset) * 3;

        // Glow
        ctx.fillStyle = pickup.color + '33';
        ctx.beginPath();
        ctx.arc(pickup.x, pickup.y + bob, pickup.radius + 10, 0, Math.PI * 2);
        ctx.fill();

        // Main
        ctx.fillStyle = pickup.color;
        ctx.beginPath();
        ctx.arc(pickup.x, pickup.y + bob, pickup.radius, 0, Math.PI * 2);
        ctx.fill();

        // Label
        ctx.fillStyle = '#fff';
        ctx.font = '10px Courier New';
        ctx.textAlign = 'center';
        ctx.fillText(pickup.name, pickup.x, pickup.y + bob + pickup.radius + 15);
        ctx.fillText(`${pickup.weight}kg`, pickup.x, pickup.y + bob + pickup.radius + 27);
    });

    // Enemies
    enemies.forEach(enemy => {
        const pulse = Math.sin(Date.now() / 200 + enemy.pulsePhase) * 0.15 + 1;
        const eyeAngle = Math.atan2(player.y - enemy.y, player.x - enemy.x);

        // Phased enemies are semi-transparent
        if (enemy.isPhased) {
            ctx.globalAlpha = 0.3;
        }

        // Legs for crawlers
        if (enemy.legs) {
            const legPhase = Date.now() / 100 + enemy.legPhase;
            ctx.strokeStyle = enemy.color;
            ctx.lineWidth = 3;
            ctx.lineCap = 'round';
            for (let i = 0; i < 6; i++) {
                const baseAngle = (i / 6) * Math.PI * 2;
                const legWave = Math.sin(legPhase + i * 1.5) * 0.3;
                const legLen = enemy.radius * 1.4;
                ctx.beginPath();
                ctx.moveTo(
                    enemy.x + Math.cos(baseAngle) * enemy.radius * 0.7,
                    enemy.y + Math.sin(baseAngle) * enemy.radius * 0.7
                );
                ctx.lineTo(
                    enemy.x + Math.cos(baseAngle + legWave) * legLen,
                    enemy.y + Math.sin(baseAngle + legWave) * legLen
                );
                ctx.stroke();
            }
        }

        // Outer glow
        ctx.fillStyle = enemy.glowColor + '33';
        ctx.beginPath();
        ctx.arc(enemy.x, enemy.y, enemy.radius * pulse + 8, 0, Math.PI * 2);
        ctx.fill();

        // Spikes
        if (enemy.spikes > 0) {
            ctx.fillStyle = enemy.color;
            for (let i = 0; i < enemy.spikes; i++) {
                const spikeAngle = (i / enemy.spikes) * Math.PI * 2 + Date.now() / 1000;
                const spikeLen = enemy.radius * 0.8;
                ctx.beginPath();
                ctx.moveTo(
                    enemy.x + Math.cos(spikeAngle - 0.3) * enemy.radius,
                    enemy.y + Math.sin(spikeAngle - 0.3) * enemy.radius
                );
                ctx.lineTo(
                    enemy.x + Math.cos(spikeAngle) * (enemy.radius + spikeLen),
                    enemy.y + Math.sin(spikeAngle) * (enemy.radius + spikeLen)
                );
                ctx.lineTo(
                    enemy.x + Math.cos(spikeAngle + 0.3) * enemy.radius,
                    enemy.y + Math.sin(spikeAngle + 0.3) * enemy.radius
                );
                ctx.closePath();
                ctx.fill();
            }
        }

        // Main body with gradient
        const bodyGradient = ctx.createRadialGradient(
            enemy.x - enemy.radius * 0.3, enemy.y - enemy.radius * 0.3, 0,
            enemy.x, enemy.y, enemy.radius
        );
        bodyGradient.addColorStop(0, enemy.glowColor);
        bodyGradient.addColorStop(0.7, enemy.color);
        bodyGradient.addColorStop(1, '#000');
        ctx.fillStyle = bodyGradient;
        ctx.beginPath();
        ctx.arc(enemy.x, enemy.y, enemy.radius, 0, Math.PI * 2);
        ctx.fill();

        // Inner pattern for tanks
        if (enemy.type === 'tank') {
            ctx.strokeStyle = '#ffffff22';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(enemy.x, enemy.y, enemy.radius * 0.6, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(enemy.x, enemy.y, enemy.radius * 0.3, 0, Math.PI * 2);
            ctx.stroke();
        }

        // Eye socket
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.arc(
            enemy.x + Math.cos(eyeAngle) * enemy.radius * 0.3,
            enemy.y + Math.sin(eyeAngle) * enemy.radius * 0.3,
            enemy.radius * 0.4, 0, Math.PI * 2
        );
        ctx.fill();

        // Eye
        const eyePulse = Math.sin(Date.now() / 100 + enemy.pulsePhase) * 0.1 + 0.9;
        ctx.fillStyle = enemy.glowColor;
        ctx.shadowColor = enemy.glowColor;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(
            enemy.x + Math.cos(eyeAngle) * enemy.radius * 0.35,
            enemy.y + Math.sin(eyeAngle) * enemy.radius * 0.35,
            enemy.radius * 0.25 * eyePulse, 0, Math.PI * 2
        );
        ctx.fill();
        ctx.shadowBlur = 0;

        // Pupil
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.arc(
            enemy.x + Math.cos(eyeAngle) * enemy.radius * 0.4,
            enemy.y + Math.sin(eyeAngle) * enemy.radius * 0.4,
            enemy.radius * 0.1, 0, Math.PI * 2
        );
        ctx.fill();

        // Reset alpha for phased enemies
        ctx.globalAlpha = 1;

        // Draw shield
        if (enemy.hasShield && enemy.shieldHp > 0) {
            ctx.strokeStyle = '#3498db';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(enemy.x, enemy.y, enemy.radius + 8, 0, Math.PI * 2);
            ctx.stroke();

            // Shield shimmer
            ctx.strokeStyle = `rgba(100, 200, 255, ${0.3 + Math.sin(Date.now() / 100) * 0.2})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(enemy.x, enemy.y, enemy.radius + 10, 0, Math.PI * 2);
            ctx.stroke();
        }

        // Bomber warning glow
        if (enemy.explodes) {
            const warningPulse = Math.sin(Date.now() / 100) * 0.3 + 0.5;
            ctx.fillStyle = `rgba(255, 100, 0, ${warningPulse * 0.3})`;
            ctx.beginPath();
            ctx.arc(enemy.x, enemy.y, enemy.radius + 20, 0, Math.PI * 2);
            ctx.fill();
        }

        // Health bar (only if damaged and not a bullet)
        if (enemy.hp < enemy.maxHp && !enemy.isBullet) {
            const hpPercent = enemy.hp / enemy.maxHp;
            const barWidth = enemy.radius * 2;
            ctx.fillStyle = '#00000088';
            ctx.fillRect(enemy.x - barWidth / 2 - 1, enemy.y - enemy.radius - 12, barWidth + 2, 6);
            ctx.fillStyle = '#333';
            ctx.fillRect(enemy.x - barWidth / 2, enemy.y - enemy.radius - 11, barWidth, 4);

            const hpGradient = ctx.createLinearGradient(
                enemy.x - barWidth / 2, 0, enemy.x - barWidth / 2 + barWidth * hpPercent, 0
            );
            hpGradient.addColorStop(0, '#e74c3c');
            hpGradient.addColorStop(1, '#c0392b');
            ctx.fillStyle = hpGradient;
            ctx.fillRect(enemy.x - barWidth / 2, enemy.y - enemy.radius - 11, barWidth * hpPercent, 4);
        }
    });

    // Draw boss
    if (bossActive && boss) {
        drawBoss();
    }

    // Bullets
    bullets.forEach(bullet => {
        ctx.fillStyle = '#4ecca3';
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, bullet.radius, 0, Math.PI * 2);
        ctx.fill();

        // Glow
        ctx.fillStyle = '#4ecca355';
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, bullet.radius + 3, 0, Math.PI * 2);
        ctx.fill();
    });

    // Player
    const angle = getAimAngle();

    // Draw gun first (behind player)
    drawGun(player.x, player.y, angle);

    // Glow
    ctx.fillStyle = '#4ecca344';
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.radius + 10, 0, Math.PI * 2);
    ctx.fill();

    // Body
    ctx.fillStyle = '#4ecca3';
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.radius, 0, Math.PI * 2);
    ctx.fill();

    // Inner highlight
    ctx.fillStyle = '#6eeec3';
    ctx.beginPath();
    ctx.arc(player.x - 3, player.y - 3, player.radius * 0.4, 0, Math.PI * 2);
    ctx.fill();

    // Face direction indicator
    ctx.fillStyle = '#2a9d7a';
    ctx.beginPath();
    ctx.arc(
        player.x + Math.cos(angle) * 6,
        player.y + Math.sin(angle) * 6,
        4, 0, Math.PI * 2
    );
    ctx.fill();

    // Speed indicator (shows when slowed)
    if (player.totalWeight > 0) {
        const speed = getPlayerSpeed();
        const speedPercent = speed / player.baseSpeed;
        ctx.fillStyle = `rgba(255, ${Math.floor(speedPercent * 255)}, 0, 0.5)`;
        ctx.font = '10px Courier New';
        ctx.textAlign = 'center';
        ctx.fillText(`${speed.toFixed(1)} spd`, player.x, player.y + player.radius + 20);
    }
}

function gameLoop() {
    update();
    draw();
    requestAnimationFrame(gameLoop);
}

// Wave management
function startWave() {
    // Check if it's boss wave
    if (wave % WAVES_PER_LEVEL === 0 && !bossActive) {
        showBossWarning();
        setTimeout(() => {
            spawnBoss();
        }, 2000);
        waveEnemies = 0;
        enemiesRemaining = 1; // Boss counts as 1
        return;
    }

    // Show level announcement at start of each level
    if ((wave - 1) % WAVES_PER_LEVEL === 0 && wave > 1) {
        showLevelStart();
    }

    // More enemies at higher levels
    waveEnemies = 5 + wave * 2 + level * 3;
    enemiesRemaining = waveEnemies;
    lastSpawn = Date.now();
}

function showBossWarning() {
    const warning = document.createElement('div');
    warning.style.cssText = `
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        color: #e74c3c;
        font-size: 48px;
        font-weight: bold;
        font-family: 'Courier New', monospace;
        text-shadow: 0 0 30px rgba(231, 76, 60, 0.8);
        z-index: 50;
        animation: pulse 0.5s ease-in-out infinite;
    `;
    warning.textContent = '⚠ BOSS INCOMING ⚠';
    warning.id = 'boss-warning';
    document.getElementById('game-container').appendChild(warning);

    // Add CSS animation
    if (!document.getElementById('warning-style')) {
        const style = document.createElement('style');
        style.id = 'warning-style';
        style.textContent = `
            @keyframes pulse {
                0%, 100% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
                50% { opacity: 0.7; transform: translate(-50%, -50%) scale(1.1); }
            }
        `;
        document.head.appendChild(style);
    }

    setTimeout(() => warning.remove(), 2000);
}

function showLevelStart() {
    const announcement = document.createElement('div');
    announcement.style.cssText = `
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        color: #f39c12;
        font-size: 64px;
        font-weight: bold;
        font-family: 'Courier New', monospace;
        text-shadow: 0 0 30px rgba(243, 156, 18, 0.8);
        z-index: 50;
        opacity: 0;
        animation: fadeInOut 2s ease-in-out forwards;
    `;
    announcement.innerHTML = `LEVEL ${level}<br><span style="font-size: 24px; color: #888;">New enemies unlocked!</span>`;
    document.getElementById('game-container').appendChild(announcement);

    // Add CSS animation
    if (!document.getElementById('announcement-style')) {
        const style = document.createElement('style');
        style.id = 'announcement-style';
        style.textContent = `
            @keyframes fadeInOut {
                0% { opacity: 0; transform: translate(-50%, -50%) scale(0.8); }
                20% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
                80% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
                100% { opacity: 0; transform: translate(-50%, -50%) scale(1.1); }
            }
        `;
        document.head.appendChild(style);
    }

    setTimeout(() => announcement.remove(), 2000);
}

function defeatBoss() {
    // Explosion effect
    for (let i = 0; i < 50; i++) {
        setTimeout(() => {
            spawnParticles(
                boss.x + (Math.random() - 0.5) * boss.radius * 2,
                boss.y + (Math.random() - 0.5) * boss.radius * 2,
                ['#ff4444', '#ff8800', '#ffff00'][Math.floor(Math.random() * 3)],
                10
            );
        }, i * 30);
    }

    // Drop multiple pickups
    for (let i = 0; i < 3 + level; i++) {
        setTimeout(() => {
            spawnPickup(
                boss.x + (Math.random() - 0.5) * 100,
                boss.y + (Math.random() - 0.5) * 100
            );
        }, 500 + i * 100);
    }

    bossActive = false;
    boss = null;
    level++;
    kills += 10;
    document.getElementById('kills').textContent = kills;
    document.getElementById('level').textContent = level;

    // Show level complete message
    showLevelComplete();
}

function showLevelComplete() {
    const overlay = document.createElement('div');
    overlay.id = 'level-complete';
    overlay.style.cssText = `
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background: rgba(0, 0, 0, 0.9);
        padding: 40px 80px;
        border-radius: 15px;
        text-align: center;
        z-index: 50;
        border: 2px solid #4ecca3;
    `;
    overlay.innerHTML = `
        <h2 style="color: #4ecca3; font-size: 36px; margin-bottom: 10px;">LEVEL ${level - 1} COMPLETE</h2>
        <p style="color: #888; font-size: 18px;">Boss defeated!</p>
        <p style="color: #4ecca3; font-size: 14px; margin-top: 20px;">Next level starting...</p>
    `;
    document.getElementById('game-container').appendChild(overlay);

    setTimeout(() => {
        overlay.remove();
        wave++;
        document.getElementById('wave').textContent = wave;
        startWave();
    }, 2500);
}

// UI updates
function updateHpUI() {
    const percent = (player.hp / player.maxHp) * 100;
    document.getElementById('hp-bar').style.width = percent + '%';
}

function updateWeightUI() {
    document.getElementById('weight').textContent = player.totalWeight.toFixed(1) + ' kg';
    // Update recoil indicator - more weight = less recoil
    const recoilPercent = Math.max(20, 100 - player.totalWeight * 3);
    document.getElementById('recoil').textContent = Math.round(recoilPercent) + '%';
}

function updateAddonUI() {
    const list = document.getElementById('addon-list');
    list.innerHTML = '';

    for (const [type, count] of Object.entries(player.addons)) {
        const addon = ADDON_TYPES[type];
        const div = document.createElement('div');
        div.className = 'addon-item';
        div.innerHTML = `
            <span class="name" style="color: ${addon.color}">${addon.name}</span>
            <span class="count">x${count}</span>
        `;
        list.appendChild(div);
    }
}

// Game state management
function startGame() {
    player = createPlayer();
    enemies = [];
    bullets = [];
    pickups = [];
    particles = [];
    wave = 1;
    kills = 0;
    level = 1;
    bossActive = false;
    boss = null;

    document.getElementById('wave').textContent = wave;
    document.getElementById('kills').textContent = kills;
    document.getElementById('level').textContent = level;
    updateHpUI();
    updateWeightUI();
    updateAddonUI();

    document.getElementById('start-screen').classList.add('hidden');
    document.getElementById('death-screen').classList.add('hidden');

    gameRunning = true;
    startWave();
}

function gameOver() {
    gameRunning = false;
    document.getElementById('final-level').textContent = level;
    document.getElementById('final-wave').textContent = wave;
    document.getElementById('final-kills').textContent = kills;
    document.getElementById('final-weight').textContent = player.totalWeight.toFixed(1);
    document.getElementById('death-screen').classList.remove('hidden');
}

// Event listeners
document.addEventListener('keydown', e => {
    keys[e.key.toLowerCase()] = true;
});

document.addEventListener('keyup', e => {
    keys[e.key.toLowerCase()] = false;
});

document.addEventListener('mousemove', e => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
});

document.addEventListener('mousedown', () => {
    mouse.down = true;
});

document.addEventListener('mouseup', () => {
    mouse.down = false;
});

document.getElementById('start-btn').addEventListener('click', startGame);
document.getElementById('restart-btn').addEventListener('click', startGame);

// Start game loop
gameLoop();
