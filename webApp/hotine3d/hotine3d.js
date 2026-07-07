import * as THREE from 'https://cdn.skypack.dev/three@0.136.0';
import { OrbitControls } from 'https://cdn.skypack.dev/three@0.136.0/examples/jsm/controls/OrbitControls.js';

/**
 * Hotine3D - 3D City Visualization Framework
 * 基于 Three.js 的城市可视化框架
 */
class Hotine3D {
    constructor(options = {}) {
        // Configuration
        this.config = {
            container: options.container || 'canvas-container',
            loadingElement: options.loadingElement || 'loading',
            bgColor: 0x1a1a2e,
            fogColor: 0x1a1a2e,
            fogDensity: 0.002,
            cameraPosition: { x: 50, y: 50, z: 50 },
            citySize: 100
        };

        // State
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.controls = null;
        this.clock = new THREE.Clock();
        this.cityGroup = new THREE.Group();
        this.isRunning = false;
        this.resizeTimeout = null;

        // Initialize
        this.init();
    }

    /**
     * Initialize the 3D scene
     */
    init() {
        // Create scene
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(this.config.bgColor);
        this.scene.fog = new THREE.FogExp2(this.config.fogColor, this.config.fogDensity);

        // Create camera
        this.camera = new THREE.PerspectiveCamera(
            60,
            window.innerWidth / window.innerHeight,
            0.1,
            1000
        );
        this.camera.position.set(
            this.config.cameraPosition.x,
            this.config.cameraPosition.y,
            this.config.cameraPosition.z
        );

        // Create renderer
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        
        // Add renderer to container
        const container = document.getElementById(this.config.container);
        container.appendChild(this.renderer.domElement);

        // Add controls
        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.05;
        this.controls.autoRotate = true;
        this.controls.autoRotateSpeed = 0.5;

        // Create city scene
        this.createCity();

        // Add lights
        this.createLights();

        // Add ground
        this.createGround();

        // Add resize listener
        window.addEventListener('resize', this.onResize.bind(this));

        // Hide loading
        const loadingElement = document.getElementById(this.config.loadingElement);
        if (loadingElement) {
            loadingElement.style.display = 'none';
        }
    }

    /**
     * Create simple city scene with buildings
     */
    createCity() {
        this.scene.add(this.cityGroup);

        // Create ground plane
        const groundGeometry = new THREE.PlaneGeometry(200, 200);
        const groundMaterial = new THREE.MeshStandardMaterial({ 
            color: 0x16213e,
            roughness: 0.8
        });
        const ground = new THREE.Mesh(groundGeometry, groundMaterial);
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -0.1;
        ground.receiveShadow = true;
        this.cityGroup.add(ground);

        // Create buildings
        const buildingCount = 150;
        const buildingGeometry = new THREE.BoxGeometry(1, 1, 1);
        
        for (let i = 0; i < buildingCount; i++) {
            const height = Math.random() * 8 + 1; // Random height between 1 and 9
            const width = Math.random() * 3 + 1;  // Random width between 1 and 4
            const depth = Math.random() * 3 + 1;  // Random depth between 1 and 4
            
            // Random position within city bounds
            const x = (Math.random() - 0.5) * this.config.citySize * 2;
            const z = (Math.random() - 0.5) * this.config.citySize * 2;
            
            // Skip if too close to center
            if (Math.abs(x) < 5 && Math.abs(z) < 5) continue;

            const buildingMaterial = new THREE.MeshStandardMaterial({
                color: this.getRandomBuildingColor(),
                roughness: 0.3,
                metalness: 0.1
            });

            const building = new THREE.Mesh(buildingGeometry, buildingMaterial);
            building.position.set(x, height / 2, z);
            building.scale.set(width, height, depth);
            building.castShadow = true;
            building.receiveShadow = true;
            
            // Store original scale for animation
            building.userData = {
                originalScale: { x: width, y: height, z: depth },
                speed: Math.random() * 0.5 + 0.5,
                offset: Math.random() * Math.PI * 2
            };

            this.cityGroup.add(building);
        }

        // Add some streets (lines)
        this.createStreets();
    }

    /**
     * Create streets/roads
     */
    createStreets() {
        const streetMaterial = new THREE.MeshStandardMaterial({
            color: 0x0f3460,
            roughness: 0.9
        });

        // Create grid of streets
        for (let i = -50; i <= 50; i += 10) {
            // Horizontal streets
            const streetH = new THREE.Mesh(
                new THREE.PlaneGeometry(200, 1),
                streetMaterial
            );
            streetH.rotation.x = -Math.PI / 2;
            streetH.position.set(0, 0.01, i);
            this.cityGroup.add(streetH);

            // Vertical streets
            const streetV = new THREE.Mesh(
                new THREE.PlaneGeometry(1, 200),
                streetMaterial
            );
            streetV.rotation.x = -Math.PI / 2;
            streetV.position.set(i, 0.01, 0);
            this.cityGroup.add(streetV);
        }
    }

    /**
     * Create lights
     */
    createLights() {
        // Ambient light
        const ambientLight = new THREE.AmbientLight(0x404040, 0.5);
        this.scene.add(ambientLight);

        // Directional light (sun)
        const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
        directionalLight.position.set(50, 100, 50);
        directionalLight.castShadow = true;
        directionalLight.shadow.mapSize.width = 2048;
        directionalLight.shadow.mapSize.height = 2048;
        directionalLight.shadow.camera.near = 0.5;
        directionalLight.shadow.camera.far = 500;
        directionalLight.shadow.camera.left = -100;
        directionalLight.shadow.camera.right = 100;
        directionalLight.shadow.camera.top = 100;
        directionalLight.shadow.camera.bottom = -100;
        this.scene.add(directionalLight);

        // Hemisphere light
        const hemisphereLight = new THREE.HemisphereLight(0x00d4ff, 0x1a1a2e, 0.3);
        this.scene.add(hemisphereLight);

        // Point lights for city glow
        const pointLight1 = new THREE.PointLight(0x00d4ff, 0.5, 100);
        pointLight1.position.set(0, 20, 0);
        this.scene.add(pointLight1);

        const pointLight2 = new THREE.PointLight(0xff6b6b, 0.5, 100);
        pointLight2.position.set(30, 20, 30);
        this.scene.add(pointLight2);
    }

    /**
     * Create ground plane
     */
    createGround() {
        const groundGeometry = new THREE.PlaneGeometry(500, 500);
        const groundMaterial = new THREE.MeshStandardMaterial({
            color: 0x16213e,
            roughness: 0.9
        });
        const ground = new THREE.Mesh(groundGeometry, groundMaterial);
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -0.1;
        ground.receiveShadow = true;
        this.scene.add(ground);
    }

    /**
     * Get random building color
     */
    getRandomBuildingColor() {
        const colors = [
            0x3498db, 0xe74c3c, 0x2ecc71, 0xf39c12, 0x9b59b6,
            0x1abc9c, 0xe67e22, 0x34495e, 0x16a085, 0x27ae60
        ];
        return colors[Math.floor(Math.random() * colors.length)];
    }

    /**
     * Handle window resize
     */
    onResize() {
        if (this.resizeTimeout) {
            clearTimeout(this.resizeTimeout);
        }

        this.resizeTimeout = setTimeout(() => {
            // Update camera
            this.camera.aspect = window.innerWidth / window.innerHeight;
            this.camera.updateProjectionMatrix();

            // Update renderer
            this.renderer.setSize(window.innerWidth, window.innerHeight);
            this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        }, 100);
    }

    /**
     * Update function - called every frame
     * 可以在此扩展自定义更新逻辑
     */
    update() {
        const time = this.clock.getElapsedTime();

        // Update controls
        this.controls.update();

        // Animate buildings (subtle pulsing effect)
        this.cityGroup.children.forEach(child => {
            if (child.userData.originalScale) {
                const { x, y, z } = child.userData.originalScale;
                const pulse = Math.sin(time * child.userData.speed + child.userData.offset) * 0.1;
                child.scale.set(
                    x + pulse * 0.1,
                    y + pulse * 0.2,
                    z + pulse * 0.1
                );
            }
        });

        // Custom update logic can be added here
        // Example: Add particle effects, weather systems, etc.
        this.onCustomUpdate(time);
    }

    /**
     * Custom update callback
     * 可以在子类中重写此方法
     */
    onCustomUpdate(time) {
        // Placeholder for custom update logic
        // This can be overridden by subclasses
    }

    /**
     * Render the scene
     */
    render() {
        this.renderer.render(this.scene, this.camera);
    }

    /**
     * Animation loop
     */
    animate() {
        if (!this.isRunning) return;

        this.update();
        this.render();
        requestAnimationFrame(this.animate.bind(this));
    }

    /**
     * Start the application
     */
    start() {
        if (this.isRunning) return;
        
        this.isRunning = true;
        this.animate();
    }

    /**
     * Stop the application
     */
    stop() {
        this.isRunning = false;
    }

    /**
     * Get camera controller
     */
    getCameraController() {
        return this.controls;
    }

    /**
     * Get camera
     */
    getCamera() {
        return this.camera;
    }

    /**
     * Get renderer
     */
    getRenderer() {
        return this.renderer;
    }

    /**
     * Get scene
     */
    getScene() {
        return this.scene;
    }

    /**
     * Set camera position
     */
    setCameraPosition(x, y, z) {
        this.camera.position.set(x, y, z);
        this.controls.target.set(0, 0, 0);
    }

    /**
     * Set auto rotate
     */
    setAutoRotate(enabled) {
        this.controls.autoRotate = enabled;
    }

    /**
     * Get current time
     */
    getTime() {
        return this.clock.getElapsedTime();
    }
}

// Export for module usage
export { Hotine3D };