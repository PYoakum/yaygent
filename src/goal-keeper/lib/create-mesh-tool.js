/**
 * @fileoverview Create Mesh Tool for combining OBJ files with texture images
 * @module create-mesh-tool
 */

import { writeFile, readFile, stat, copyFile } from 'fs/promises';
import { existsSync } from 'fs';
import { createHash } from 'crypto';
import { extname, basename, dirname, join } from 'path';

/**
 * @typedef {Object} MeshOptions
 * @property {boolean} [overwrite=false] - Overwrite if output files exist
 * @property {boolean} [createDirectories=true] - Create parent directories
 * @property {string} [materialName='textured_material'] - Name for the material
 * @property {boolean} [copySourceFiles=true] - Copy OBJ and texture to output directory
 * @property {string} [outputFormat='obj'] - Output format: 'obj', 'glb', 'gltf'
 */

/**
 * @typedef {Object} MaterialProperties
 * @property {Object} [ambient] - Ambient color {r, g, b}
 * @property {Object} [diffuse] - Diffuse color {r, g, b}
 * @property {Object} [specular] - Specular color {r, g, b}
 * @property {number} [shininess] - Specular exponent
 * @property {number} [opacity] - Opacity (0-1)
 */

/**
 * Create Mesh Tool for combining OBJ 3D models with texture images
 * Creates a complete mesh with proper material and texture references
 */
export class CreateMeshTool {
  /**
   * @param {import('./sandbox-manager.js').SandboxManager} sandboxManager
   * @param {Object} [config]
   * @param {number} [config.maxFileSize] - Maximum output file size in bytes
   */
  constructor(sandboxManager, config = {}) {
    if (!sandboxManager) {
      throw new Error('SandboxManager is required for CreateMeshTool');
    }

    /** @type {import('./sandbox-manager.js').SandboxManager} */
    this.sandboxManager = sandboxManager;

    /** @type {number} */
    this.maxFileSize = config.maxFileSize || 200 * 1024 * 1024; // 200MB default

    /** @type {string[]} */
    this.supportedTextureFormats = ['png', 'jpg', 'jpeg', 'tga', 'bmp', 'tiff', 'webp'];

    /** @type {string[]} */
    this.supportedOutputFormats = ['obj', 'glb', 'gltf'];
  }

  /**
   * Main entry point - create a mesh from OBJ and texture
   * @param {Object} args
   * @param {string} [args.sessionId] - Session ID for sandbox isolation
   * @param {string} args.objPath - Path to the source OBJ file
   * @param {string} args.texturePath - Path to the texture image file
   * @param {string} args.outputPath - Output path for the mesh (directory or file)
   * @param {MeshOptions} [args.options] - Mesh creation options
   * @param {MaterialProperties} [args.material] - Additional material properties
   * @returns {Promise<Object>} MCP-compatible response
   */
  async execute(args) {
    const {
      sessionId,
      objPath,
      texturePath,
      outputPath,
      options = {},
      material = {}
    } = args;

    if (!objPath) {
      return this.formatError('objPath is required');
    }
    if (!texturePath) {
      return this.formatError('texturePath is required');
    }
    if (!outputPath) {
      return this.formatError('outputPath is required');
    }

    // Resolve paths within sandbox
    const absObjPath = await this.sandboxManager.resolvePath(sessionId, objPath);
    const absTexturePath = await this.sandboxManager.resolvePath(sessionId, texturePath);

    // Validate source files exist
    if (!existsSync(absObjPath)) {
      return this.formatError(`OBJ file not found: ${objPath}`);
    }
    if (!existsSync(absTexturePath)) {
      return this.formatError(`Texture file not found: ${texturePath}`);
    }

    // Validate texture format
    const textureExt = extname(texturePath).slice(1).toLowerCase();
    if (!this.supportedTextureFormats.includes(textureExt)) {
      return this.formatError(`Unsupported texture format: ${textureExt}. Supported: ${this.supportedTextureFormats.join(', ')}`);
    }

    // Determine output format and paths
    const outputFormat = options.outputFormat || 'obj';
    if (!this.supportedOutputFormats.includes(outputFormat)) {
      return this.formatError(`Unsupported output format: ${outputFormat}. Supported: ${this.supportedOutputFormats.join(', ')}`);
    }

    try {
      let result;
      switch (outputFormat) {
        case 'obj':
          result = await this.createObjMesh(sessionId, absObjPath, absTexturePath, outputPath, options, material);
          break;
        case 'glb':
        case 'gltf':
          result = await this.createGltfMesh(sessionId, absObjPath, absTexturePath, outputPath, outputFormat, options, material);
          break;
        default:
          return this.formatError(`Output format not implemented: ${outputFormat}`);
      }

      return this.formatResponse(result);
    } catch (err) {
      return this.formatError(`Failed to create mesh: ${err.message}`);
    }
  }

  /**
   * Create OBJ mesh with MTL and texture
   * @param {string} sessionId
   * @param {string} absObjPath
   * @param {string} absTexturePath
   * @param {string} outputPath
   * @param {MeshOptions} options
   * @param {MaterialProperties} material
   * @returns {Promise<Object>}
   */
  async createObjMesh(sessionId, absObjPath, absTexturePath, outputPath, options, material) {
    const materialName = options.materialName || 'textured_material';

    // Determine output directory and file names
    let outputDir, objFileName;
    if (outputPath.endsWith('.obj')) {
      outputDir = dirname(outputPath);
      objFileName = basename(outputPath);
    } else {
      outputDir = outputPath;
      objFileName = basename(absObjPath);
    }

    const absOutputDir = await this.sandboxManager.resolvePath(sessionId, outputDir);

    // Ensure output directory exists
    if (options.createDirectories !== false) {
      await this.sandboxManager.ensureParentDir(join(absOutputDir, 'placeholder'));
    }

    const mtlFileName = objFileName.replace('.obj', '.mtl');
    const textureFileName = basename(absTexturePath);

    const absOutputObjPath = join(absOutputDir, objFileName);
    const absOutputMtlPath = join(absOutputDir, mtlFileName);
    const absOutputTexturePath = join(absOutputDir, textureFileName);

    // Check for existing files
    if (!options.overwrite) {
      if (existsSync(absOutputObjPath)) {
        throw new Error(`Output OBJ file already exists: ${join(outputDir, objFileName)}`);
      }
      if (existsSync(absOutputMtlPath)) {
        throw new Error(`Output MTL file already exists: ${join(outputDir, mtlFileName)}`);
      }
    }

    // Read and modify OBJ file
    let objContent = await readFile(absObjPath, 'utf-8');

    // Remove existing mtllib and usemtl directives
    objContent = objContent.replace(/^mtllib\s+.*$/gm, '');
    objContent = objContent.replace(/^usemtl\s+.*$/gm, '');

    // Add new mtllib reference at the top (after comments)
    const lines = objContent.split('\n');
    let insertIndex = 0;
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].startsWith('#') && lines[i].trim() !== '') {
        insertIndex = i;
        break;
      }
      insertIndex = i + 1;
    }
    lines.splice(insertIndex, 0, `mtllib ${mtlFileName}`, '');

    // Add usemtl before the first face
    let usemtlAdded = false;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim().startsWith('f ') && !usemtlAdded) {
        lines.splice(i, 0, `usemtl ${materialName}`);
        usemtlAdded = true;
        break;
      }
    }

    objContent = lines.join('\n');

    // Generate MTL file content
    const mtlContent = this.generateMtlContent(materialName, textureFileName, material);

    // Write files
    const objBuffer = Buffer.from(objContent, 'utf-8');
    const mtlBuffer = Buffer.from(mtlContent, 'utf-8');

    // Validate total size
    const textureStats = await stat(absTexturePath);
    const totalSize = objBuffer.length + mtlBuffer.length + textureStats.size;
    if (totalSize > this.maxFileSize) {
      throw new Error(`Total mesh size ${totalSize} bytes exceeds maximum ${this.maxFileSize} bytes`);
    }

    // Write OBJ
    await writeFile(absOutputObjPath, objBuffer);
    this.sandboxManager.updateSandboxSize(sessionId, objBuffer.length);

    // Write MTL
    await writeFile(absOutputMtlPath, mtlBuffer);
    this.sandboxManager.updateSandboxSize(sessionId, mtlBuffer.length);

    // Copy texture if requested (or if output dir is different)
    if (options.copySourceFiles !== false && absOutputTexturePath !== absTexturePath) {
      await copyFile(absTexturePath, absOutputTexturePath);
      this.sandboxManager.updateSandboxSize(sessionId, textureStats.size);
    }

    const objStats = await stat(absOutputObjPath);
    const mtlStats = await stat(absOutputMtlPath);

    return {
      success: true,
      format: 'obj',
      files: {
        obj: {
          path: join(outputDir, objFileName),
          size: objStats.size,
          checksum: `sha256:${this.calculateChecksum(objBuffer)}`
        },
        mtl: {
          path: join(outputDir, mtlFileName),
          size: mtlStats.size,
          checksum: `sha256:${this.calculateChecksum(mtlBuffer)}`
        },
        texture: {
          path: join(outputDir, textureFileName),
          size: textureStats.size
        }
      },
      materialName,
      created: new Date().toISOString()
    };
  }

  /**
   * Create GLTF/GLB mesh (basic implementation)
   * @param {string} sessionId
   * @param {string} absObjPath
   * @param {string} absTexturePath
   * @param {string} outputPath
   * @param {string} format
   * @param {MeshOptions} options
   * @param {MaterialProperties} material
   * @returns {Promise<Object>}
   */
  async createGltfMesh(sessionId, absObjPath, absTexturePath, outputPath, format, options, material) {
    // Read OBJ file
    const objContent = await readFile(absObjPath, 'utf-8');

    // Parse OBJ
    const { vertices, normals, texCoords, faces } = this.parseObj(objContent);

    // Read texture as base64 for embedded GLTF
    const textureBuffer = await readFile(absTexturePath);
    const textureExt = extname(absTexturePath).slice(1).toLowerCase();
    const mimeType = this.getMimeType(textureExt);

    // Build GLTF structure
    const gltf = this.buildGltfDocument(vertices, normals, texCoords, faces, textureBuffer, mimeType, material, format === 'glb');

    // Determine output path
    let absOutputPath;
    if (outputPath.endsWith(`.${format}`)) {
      absOutputPath = await this.sandboxManager.resolvePath(sessionId, outputPath);
    } else {
      const fileName = basename(absObjPath, '.obj') + `.${format}`;
      absOutputPath = await this.sandboxManager.resolvePath(sessionId, join(outputPath, fileName));
    }

    // Ensure directory exists
    if (options.createDirectories !== false) {
      await this.sandboxManager.ensureParentDir(absOutputPath);
    }

    // Check if exists
    if (!options.overwrite && existsSync(absOutputPath)) {
      throw new Error(`Output file already exists: ${outputPath}`);
    }

    let outputBuffer;
    if (format === 'glb') {
      outputBuffer = this.generateGlb(gltf);
    } else {
      outputBuffer = Buffer.from(JSON.stringify(gltf, null, 2), 'utf-8');
    }

    // Validate size
    if (outputBuffer.length > this.maxFileSize) {
      throw new Error(`Output size ${outputBuffer.length} bytes exceeds maximum ${this.maxFileSize} bytes`);
    }

    await writeFile(absOutputPath, outputBuffer);
    this.sandboxManager.updateSandboxSize(sessionId, outputBuffer.length);

    const stats = await stat(absOutputPath);

    return {
      success: true,
      format,
      path: outputPath.endsWith(`.${format}`) ? outputPath : join(outputPath, basename(absOutputPath)),
      size: stats.size,
      checksum: `sha256:${this.calculateChecksum(outputBuffer)}`,
      vertexCount: vertices.length / 3,
      faceCount: faces.length / 3,
      created: new Date().toISOString()
    };
  }

  /**
   * Parse OBJ content into arrays
   * @param {string} content
   * @returns {Object}
   */
  parseObj(content) {
    const vertices = [];
    const normals = [];
    const texCoords = [];
    const faces = [];

    const tempVertices = [];
    const tempNormals = [];
    const tempTexCoords = [];

    const lines = content.split('\n');
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      const cmd = parts[0];

      switch (cmd) {
        case 'v':
          tempVertices.push([
            parseFloat(parts[1]) || 0,
            parseFloat(parts[2]) || 0,
            parseFloat(parts[3]) || 0
          ]);
          break;
        case 'vn':
          tempNormals.push([
            parseFloat(parts[1]) || 0,
            parseFloat(parts[2]) || 0,
            parseFloat(parts[3]) || 0
          ]);
          break;
        case 'vt':
          tempTexCoords.push([
            parseFloat(parts[1]) || 0,
            parseFloat(parts[2]) || 0
          ]);
          break;
        case 'f':
          // Parse face - can be v, v/vt, v/vt/vn, or v//vn
          const faceVerts = [];
          for (let i = 1; i < parts.length; i++) {
            const indices = parts[i].split('/');
            const vi = parseInt(indices[0], 10) - 1;
            const ti = indices[1] ? parseInt(indices[1], 10) - 1 : -1;
            const ni = indices[2] ? parseInt(indices[2], 10) - 1 : -1;

            faceVerts.push({ vi, ti, ni });
          }

          // Triangulate if needed (fan triangulation)
          for (let i = 1; i < faceVerts.length - 1; i++) {
            const v0 = faceVerts[0];
            const v1 = faceVerts[i];
            const v2 = faceVerts[i + 1];

            for (const v of [v0, v1, v2]) {
              if (tempVertices[v.vi]) {
                vertices.push(...tempVertices[v.vi]);
              }
              if (v.ti >= 0 && tempTexCoords[v.ti]) {
                texCoords.push(...tempTexCoords[v.ti]);
              }
              if (v.ni >= 0 && tempNormals[v.ni]) {
                normals.push(...tempNormals[v.ni]);
              }
              faces.push(faces.length);
            }
          }
          break;
      }
    }

    return {
      vertices: new Float32Array(vertices),
      normals: normals.length > 0 ? new Float32Array(normals) : null,
      texCoords: texCoords.length > 0 ? new Float32Array(texCoords) : null,
      faces: new Uint32Array(faces)
    };
  }

  /**
   * Build GLTF document structure
   * @param {Float32Array} vertices
   * @param {Float32Array|null} normals
   * @param {Float32Array|null} texCoords
   * @param {Uint32Array} faces
   * @param {Buffer} textureBuffer
   * @param {string} mimeType
   * @param {MaterialProperties} material
   * @param {boolean} forGlb
   * @returns {Object}
   */
  buildGltfDocument(vertices, normals, texCoords, faces, textureBuffer, mimeType, material, forGlb) {
    const gltf = {
      asset: {
        version: '2.0',
        generator: 'CreateMeshTool'
      },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{
        primitives: [{
          attributes: { POSITION: 0 },
          indices: 1,
          material: 0
        }]
      }],
      materials: [{
        pbrMetallicRoughness: {
          baseColorTexture: { index: 0 },
          metallicFactor: 0.0,
          roughnessFactor: 0.8
        }
      }],
      textures: [{ source: 0, sampler: 0 }],
      samplers: [{
        magFilter: 9729,  // LINEAR
        minFilter: 9987,  // LINEAR_MIPMAP_LINEAR
        wrapS: 10497,     // REPEAT
        wrapT: 10497      // REPEAT
      }],
      images: [],
      accessors: [],
      bufferViews: [],
      buffers: []
    };

    // Apply additional material properties
    if (material.diffuse) {
      gltf.materials[0].pbrMetallicRoughness.baseColorFactor = [
        material.diffuse.r || 1,
        material.diffuse.g || 1,
        material.diffuse.b || 1,
        material.opacity || 1
      ];
    }

    // Build binary buffer
    const buffers = [];
    let byteOffset = 0;

    // Positions
    const positionBuffer = Buffer.from(vertices.buffer);
    buffers.push(positionBuffer);
    gltf.bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: positionBuffer.length,
      target: 34962  // ARRAY_BUFFER
    });
    gltf.accessors.push({
      bufferView: 0,
      byteOffset: 0,
      componentType: 5126,  // FLOAT
      count: vertices.length / 3,
      type: 'VEC3',
      min: this.getMin(vertices, 3),
      max: this.getMax(vertices, 3)
    });
    byteOffset += positionBuffer.length;

    // Indices
    const indexBuffer = Buffer.from(faces.buffer);
    buffers.push(indexBuffer);
    gltf.bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: indexBuffer.length,
      target: 34963  // ELEMENT_ARRAY_BUFFER
    });
    gltf.accessors.push({
      bufferView: 1,
      byteOffset: 0,
      componentType: 5125,  // UNSIGNED_INT
      count: faces.length,
      type: 'SCALAR'
    });
    byteOffset += indexBuffer.length;

    let attrIndex = 2;

    // Texture coordinates
    if (texCoords && texCoords.length > 0) {
      const texCoordBuffer = Buffer.from(texCoords.buffer);
      buffers.push(texCoordBuffer);
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset,
        byteLength: texCoordBuffer.length,
        target: 34962
      });
      gltf.accessors.push({
        bufferView: attrIndex,
        byteOffset: 0,
        componentType: 5126,
        count: texCoords.length / 2,
        type: 'VEC2'
      });
      gltf.meshes[0].primitives[0].attributes.TEXCOORD_0 = attrIndex;
      byteOffset += texCoordBuffer.length;
      attrIndex++;
    }

    // Normals
    if (normals && normals.length > 0) {
      const normalBuffer = Buffer.from(normals.buffer);
      buffers.push(normalBuffer);
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset,
        byteLength: normalBuffer.length,
        target: 34962
      });
      gltf.accessors.push({
        bufferView: attrIndex,
        byteOffset: 0,
        componentType: 5126,
        count: normals.length / 3,
        type: 'VEC3'
      });
      gltf.meshes[0].primitives[0].attributes.NORMAL = attrIndex;
      byteOffset += normalBuffer.length;
      attrIndex++;
    }

    // Image
    if (forGlb) {
      // For GLB, embed image in buffer
      // Align to 4-byte boundary
      const padding = (4 - (byteOffset % 4)) % 4;
      if (padding > 0) {
        buffers.push(Buffer.alloc(padding));
        byteOffset += padding;
      }

      buffers.push(textureBuffer);
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset,
        byteLength: textureBuffer.length
      });
      gltf.images.push({
        bufferView: gltf.bufferViews.length - 1,
        mimeType
      });
      byteOffset += textureBuffer.length;
    } else {
      // For GLTF, use data URI
      gltf.images.push({
        uri: `data:${mimeType};base64,${textureBuffer.toString('base64')}`
      });
    }

    // Combine all buffers
    const combinedBuffer = Buffer.concat(buffers);

    if (forGlb) {
      gltf.buffers.push({ byteLength: combinedBuffer.length });
      gltf._binaryBuffer = combinedBuffer;
    } else {
      gltf.buffers.push({
        uri: `data:application/octet-stream;base64,${combinedBuffer.toString('base64')}`,
        byteLength: combinedBuffer.length
      });
    }

    return gltf;
  }

  /**
   * Generate GLB binary
   * @param {Object} gltf
   * @returns {Buffer}
   */
  generateGlb(gltf) {
    const binaryBuffer = gltf._binaryBuffer;
    delete gltf._binaryBuffer;

    const jsonString = JSON.stringify(gltf);
    const jsonBuffer = Buffer.from(jsonString, 'utf-8');

    // Pad JSON to 4-byte alignment
    const jsonPadding = (4 - (jsonBuffer.length % 4)) % 4;
    const paddedJsonBuffer = Buffer.concat([jsonBuffer, Buffer.alloc(jsonPadding, 0x20)]);  // Space padding

    // Pad binary to 4-byte alignment
    const binPadding = (4 - (binaryBuffer.length % 4)) % 4;
    const paddedBinBuffer = Buffer.concat([binaryBuffer, Buffer.alloc(binPadding, 0x00)]);

    // GLB header (12 bytes)
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546C67, 0);  // Magic: glTF
    header.writeUInt32LE(2, 4);            // Version: 2
    header.writeUInt32LE(12 + 8 + paddedJsonBuffer.length + 8 + paddedBinBuffer.length, 8);  // Total length

    // JSON chunk header (8 bytes)
    const jsonChunkHeader = Buffer.alloc(8);
    jsonChunkHeader.writeUInt32LE(paddedJsonBuffer.length, 0);
    jsonChunkHeader.writeUInt32LE(0x4E4F534A, 4);  // Type: JSON

    // Binary chunk header (8 bytes)
    const binChunkHeader = Buffer.alloc(8);
    binChunkHeader.writeUInt32LE(paddedBinBuffer.length, 0);
    binChunkHeader.writeUInt32LE(0x004E4942, 4);  // Type: BIN

    return Buffer.concat([header, jsonChunkHeader, paddedJsonBuffer, binChunkHeader, paddedBinBuffer]);
  }

  /**
   * Get min values from array
   * @param {Float32Array} arr
   * @param {number} stride
   * @returns {number[]}
   */
  getMin(arr, stride) {
    const min = new Array(stride).fill(Infinity);
    for (let i = 0; i < arr.length; i += stride) {
      for (let j = 0; j < stride; j++) {
        min[j] = Math.min(min[j], arr[i + j]);
      }
    }
    return min;
  }

  /**
   * Get max values from array
   * @param {Float32Array} arr
   * @param {number} stride
   * @returns {number[]}
   */
  getMax(arr, stride) {
    const max = new Array(stride).fill(-Infinity);
    for (let i = 0; i < arr.length; i += stride) {
      for (let j = 0; j < stride; j++) {
        max[j] = Math.max(max[j], arr[i + j]);
      }
    }
    return max;
  }

  /**
   * Get MIME type for image extension
   * @param {string} ext
   * @returns {string}
   */
  getMimeType(ext) {
    const mimeTypes = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
      webp: 'image/webp',
      tga: 'image/x-targa',
      bmp: 'image/bmp',
      tiff: 'image/tiff'
    };
    return mimeTypes[ext] || 'application/octet-stream';
  }

  /**
   * Generate MTL file content
   * @param {string} materialName
   * @param {string} textureFileName
   * @param {MaterialProperties} material
   * @returns {string}
   */
  generateMtlContent(materialName, textureFileName, material) {
    const lines = [];
    lines.push('# MTL file generated by CreateMeshTool');
    lines.push('');
    lines.push(`newmtl ${materialName}`);

    // Ambient color
    const ambient = material.ambient || { r: 0.2, g: 0.2, b: 0.2 };
    lines.push(`Ka ${ambient.r} ${ambient.g} ${ambient.b}`);

    // Diffuse color
    const diffuse = material.diffuse || { r: 1.0, g: 1.0, b: 1.0 };
    lines.push(`Kd ${diffuse.r} ${diffuse.g} ${diffuse.b}`);

    // Specular color
    const specular = material.specular || { r: 0.5, g: 0.5, b: 0.5 };
    lines.push(`Ks ${specular.r} ${specular.g} ${specular.b}`);

    // Specular exponent
    lines.push(`Ns ${material.shininess || 50}`);

    // Opacity
    lines.push(`d ${material.opacity !== undefined ? material.opacity : 1.0}`);

    // Illumination model (2 = highlight on)
    lines.push('illum 2');

    // Diffuse texture map
    lines.push(`map_Kd ${textureFileName}`);

    return lines.join('\n') + '\n';
  }

  /**
   * Calculate SHA256 checksum
   * @param {Buffer} buffer
   * @returns {string}
   */
  calculateChecksum(buffer) {
    return createHash('sha256').update(buffer).digest('hex');
  }

  /**
   * Format success response in MCP-compatible format
   * @param {Object} data
   * @returns {Object}
   */
  formatResponse(data) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(data, null, 2)
        }
      ]
    };
  }

  /**
   * Format error response
   * @param {string} message
   * @returns {Object}
   */
  formatError(message) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ error: message })
        }
      ],
      isError: true
    };
  }

  /**
   * Register tool with router
   * @param {import('./tool-router.js').ToolRouter} router
   */
  registerTools(router) {
    router.registerTool(
      'create_mesh',
      this.execute.bind(this),
      {
        name: 'create_mesh',
        description: 'Create a complete 3D mesh by combining an OBJ file with a texture image. Generates properly linked OBJ+MTL files or converts to GLB/GLTF format. The mesh can then be used in 3D applications, game engines, or web viewers.',
        inputSchema: {
          type: 'object',
          properties: {
            sessionId: {
              type: 'string',
              description: 'Session ID for sandbox isolation (optional, uses "default" if not provided)'
            },
            objPath: {
              type: 'string',
              description: 'Path to the source OBJ file within the sandbox'
            },
            texturePath: {
              type: 'string',
              description: 'Path to the texture image file within the sandbox (PNG, JPG, TGA, BMP, TIFF, WebP)'
            },
            outputPath: {
              type: 'string',
              description: 'Output path (directory for OBJ format, or full file path for GLB/GLTF)'
            },
            options: {
              type: 'object',
              description: 'Mesh creation options',
              properties: {
                overwrite: {
                  type: 'boolean',
                  default: false,
                  description: 'Overwrite if output files already exist'
                },
                createDirectories: {
                  type: 'boolean',
                  default: true,
                  description: 'Create parent directories if needed'
                },
                materialName: {
                  type: 'string',
                  default: 'textured_material',
                  description: 'Name for the material in MTL file'
                },
                copySourceFiles: {
                  type: 'boolean',
                  default: true,
                  description: 'Copy source OBJ and texture to output directory (OBJ format only)'
                },
                outputFormat: {
                  type: 'string',
                  enum: ['obj', 'glb', 'gltf'],
                  default: 'obj',
                  description: 'Output format: obj (OBJ+MTL), glb (binary GLTF), gltf (JSON GLTF)'
                }
              }
            },
            material: {
              type: 'object',
              description: 'Additional material properties',
              properties: {
                ambient: {
                  type: 'object',
                  description: 'Ambient color',
                  properties: {
                    r: { type: 'number', minimum: 0, maximum: 1 },
                    g: { type: 'number', minimum: 0, maximum: 1 },
                    b: { type: 'number', minimum: 0, maximum: 1 }
                  }
                },
                diffuse: {
                  type: 'object',
                  description: 'Diffuse/base color',
                  properties: {
                    r: { type: 'number', minimum: 0, maximum: 1 },
                    g: { type: 'number', minimum: 0, maximum: 1 },
                    b: { type: 'number', minimum: 0, maximum: 1 }
                  }
                },
                specular: {
                  type: 'object',
                  description: 'Specular highlight color',
                  properties: {
                    r: { type: 'number', minimum: 0, maximum: 1 },
                    g: { type: 'number', minimum: 0, maximum: 1 },
                    b: { type: 'number', minimum: 0, maximum: 1 }
                  }
                },
                shininess: {
                  type: 'number',
                  minimum: 0,
                  maximum: 1000,
                  default: 50,
                  description: 'Specular exponent (shininess)'
                },
                opacity: {
                  type: 'number',
                  minimum: 0,
                  maximum: 1,
                  default: 1,
                  description: 'Material opacity (1 = fully opaque)'
                }
              }
            }
          },
          required: ['objPath', 'texturePath', 'outputPath']
        }
      }
    );
  }
}

/**
 * Create a CreateMeshTool instance
 * @param {import('./sandbox-manager.js').SandboxManager} sandboxManager
 * @param {Object} [config]
 * @returns {CreateMeshTool}
 */
export function createMeshTool(sandboxManager, config) {
  return new CreateMeshTool(sandboxManager, config);
}

export default CreateMeshTool;
