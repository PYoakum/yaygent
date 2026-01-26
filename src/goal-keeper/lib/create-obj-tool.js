/**
 * @fileoverview Create OBJ Tool for generating 3D model OBJ files
 * @module create-obj-tool
 */

import { writeFile, stat } from 'fs/promises';
import { existsSync } from 'fs';
import { createHash } from 'crypto';
import { extname, basename, dirname, join } from 'path';

/**
 * @typedef {Object} Vertex
 * @property {number} x - X coordinate
 * @property {number} y - Y coordinate
 * @property {number} z - Z coordinate
 */

/**
 * @typedef {Object} TextureCoord
 * @property {number} u - U coordinate (0-1)
 * @property {number} v - V coordinate (0-1)
 */

/**
 * @typedef {Object} Normal
 * @property {number} x - X component
 * @property {number} y - Y component
 * @property {number} z - Z component
 */

/**
 * @typedef {Object} Face
 * @property {number[]} vertices - Vertex indices (1-based)
 * @property {number[]} [textures] - Texture coordinate indices (1-based)
 * @property {number[]} [normals] - Normal indices (1-based)
 */

/**
 * @typedef {Object} ObjOptions
 * @property {boolean} [overwrite=false] - Overwrite if file exists
 * @property {boolean} [createDirectories=true] - Create parent directories
 * @property {string} [objectName] - Name for the object (o directive)
 * @property {string} [groupName] - Name for the group (g directive)
 * @property {string} [materialLibrary] - MTL file to reference
 * @property {string} [materialName] - Material to use (usemtl directive)
 * @property {boolean} [generateMtl=false] - Generate accompanying MTL file
 * @property {Object} [material] - Material properties for MTL generation
 */

/**
 * Create OBJ Tool for generating 3D model files in Wavefront OBJ format
 * Allows an LLM to create OBJ files for 3D models
 */
export class CreateObjTool {
  /**
   * @param {import('./sandbox-manager.js').SandboxManager} sandboxManager
   * @param {Object} [config]
   * @param {number} [config.maxFileSize] - Maximum OBJ file size in bytes
   */
  constructor(sandboxManager, config = {}) {
    if (!sandboxManager) {
      throw new Error('SandboxManager is required for CreateObjTool');
    }

    /** @type {import('./sandbox-manager.js').SandboxManager} */
    this.sandboxManager = sandboxManager;

    /** @type {number} */
    this.maxFileSize = config.maxFileSize || 100 * 1024 * 1024; // 100MB default
  }

  /**
   * Main entry point - create an OBJ file
   * @param {Object} args
   * @param {string} [args.sessionId] - Session ID for sandbox isolation
   * @param {string} args.path - Output path for the OBJ file
   * @param {string} [args.inputType='structured'] - Input type: 'structured', 'raw'
   * @param {Vertex[]} [args.vertices] - Array of vertex positions
   * @param {TextureCoord[]} [args.textureCoords] - Array of texture coordinates
   * @param {Normal[]} [args.normals] - Array of vertex normals
   * @param {Face[]} [args.faces] - Array of face definitions
   * @param {string} [args.rawContent] - Raw OBJ file content (for inputType='raw')
   * @param {ObjOptions} [args.options] - OBJ creation options
   * @returns {Promise<Object>} MCP-compatible response
   */
  async execute(args) {
    const {
      sessionId,
      path,
      inputType = 'structured',
      vertices = [],
      textureCoords = [],
      normals = [],
      faces = [],
      rawContent,
      options = {}
    } = args;

    if (!path) {
      return this.formatError('path is required');
    }

    // Validate file extension
    const ext = extname(path).toLowerCase();
    if (ext && ext !== '.obj') {
      return this.formatError(`Invalid file extension: ${ext}. OBJ files must have .obj extension.`);
    }

    // Resolve path within sandbox
    const absPath = await this.sandboxManager.resolvePath(sessionId, path);

    // Check if file exists
    const fileExists = existsSync(absPath);
    if (fileExists && !options.overwrite) {
      return this.formatError(`File already exists: ${path}. Set options.overwrite=true to replace.`);
    }

    // Generate OBJ content
    let objContent;
    try {
      if (inputType === 'raw') {
        if (!rawContent) {
          return this.formatError('rawContent is required for inputType "raw"');
        }
        objContent = rawContent;
      } else {
        objContent = this.generateObjContent({
          vertices,
          textureCoords,
          normals,
          faces,
          options
        });
      }
    } catch (err) {
      return this.formatError(`Failed to generate OBJ content: ${err.message}`);
    }

    const buffer = Buffer.from(objContent, 'utf-8');

    // Validate size
    if (buffer.length > this.maxFileSize) {
      return this.formatError(`OBJ file size ${buffer.length} bytes exceeds maximum ${this.maxFileSize} bytes`);
    }

    try {
      this.sandboxManager.validateFileSize(buffer.length, sessionId);
    } catch (err) {
      return this.formatError(`Sandbox size limit exceeded: ${err.message}`);
    }

    // Ensure parent directory exists
    if (options.createDirectories !== false) {
      await this.sandboxManager.ensureParentDir(absPath);
    }

    // Write the OBJ file
    await writeFile(absPath, buffer);

    // Update size tracking
    const existingSize = fileExists ? (await stat(absPath).catch(() => ({ size: 0 }))).size : 0;
    this.sandboxManager.updateSandboxSize(sessionId, buffer.length - existingSize);

    // Generate MTL file if requested
    let mtlPath = null;
    if (options.generateMtl && options.material) {
      mtlPath = await this.generateMtlFile(sessionId, path, options.material, options);
    }

    // Calculate checksum
    const checksum = this.calculateChecksum(buffer);

    const stats = await stat(absPath);

    const response = {
      success: true,
      path,
      size: stats.size,
      checksum: `sha256:${checksum}`,
      created: stats.birthtime.toISOString(),
      vertexCount: vertices.length,
      faceCount: faces.length,
      textureCoordCount: textureCoords.length,
      normalCount: normals.length
    };

    if (mtlPath) {
      response.mtlPath = mtlPath;
    }

    return this.formatResponse(response);
  }

  /**
   * Generate OBJ file content from structured data
   * @param {Object} data
   * @returns {string}
   */
  generateObjContent(data) {
    const { vertices, textureCoords, normals, faces, options } = data;
    const lines = [];

    // Add header comment
    lines.push('# OBJ file generated by CreateObjTool');
    lines.push(`# Vertices: ${vertices.length}, Faces: ${faces.length}`);
    lines.push('');

    // Add material library reference
    if (options.materialLibrary) {
      lines.push(`mtllib ${options.materialLibrary}`);
      lines.push('');
    }

    // Add object name
    if (options.objectName) {
      lines.push(`o ${options.objectName}`);
    }

    // Add group name
    if (options.groupName) {
      lines.push(`g ${options.groupName}`);
    }

    // Add vertices (v x y z)
    for (const v of vertices) {
      if (typeof v.x !== 'number' || typeof v.y !== 'number' || typeof v.z !== 'number') {
        throw new Error('Each vertex must have numeric x, y, z properties');
      }
      lines.push(`v ${v.x} ${v.y} ${v.z}`);
    }

    if (vertices.length > 0) {
      lines.push('');
    }

    // Add texture coordinates (vt u v)
    for (const vt of textureCoords) {
      if (typeof vt.u !== 'number' || typeof vt.v !== 'number') {
        throw new Error('Each texture coordinate must have numeric u, v properties');
      }
      lines.push(`vt ${vt.u} ${vt.v}`);
    }

    if (textureCoords.length > 0) {
      lines.push('');
    }

    // Add normals (vn x y z)
    for (const vn of normals) {
      if (typeof vn.x !== 'number' || typeof vn.y !== 'number' || typeof vn.z !== 'number') {
        throw new Error('Each normal must have numeric x, y, z properties');
      }
      lines.push(`vn ${vn.x} ${vn.y} ${vn.z}`);
    }

    if (normals.length > 0) {
      lines.push('');
    }

    // Add material usage
    if (options.materialName) {
      lines.push(`usemtl ${options.materialName}`);
    }

    // Add faces (f v1/vt1/vn1 v2/vt2/vn2 ...)
    for (const face of faces) {
      if (!Array.isArray(face.vertices) || face.vertices.length < 3) {
        throw new Error('Each face must have at least 3 vertex indices');
      }

      const faceIndices = face.vertices.map((vi, idx) => {
        // Validate vertex index (1-based in OBJ)
        if (typeof vi !== 'number' || vi < 1 || vi > vertices.length) {
          throw new Error(`Invalid vertex index ${vi}. Must be 1-${vertices.length}`);
        }

        let indexStr = vi.toString();

        // Add texture index if present
        if (face.textures && face.textures[idx] !== undefined) {
          const ti = face.textures[idx];
          if (ti !== null && (ti < 1 || ti > textureCoords.length)) {
            throw new Error(`Invalid texture index ${ti}. Must be 1-${textureCoords.length}`);
          }
          indexStr += '/' + (ti || '');

          // Add normal index if present
          if (face.normals && face.normals[idx] !== undefined) {
            const ni = face.normals[idx];
            if (ni !== null && (ni < 1 || ni > normals.length)) {
              throw new Error(`Invalid normal index ${ni}. Must be 1-${normals.length}`);
            }
            indexStr += '/' + (ni || '');
          }
        } else if (face.normals && face.normals[idx] !== undefined) {
          // Normal without texture: v//vn format
          const ni = face.normals[idx];
          if (ni !== null && (ni < 1 || ni > normals.length)) {
            throw new Error(`Invalid normal index ${ni}. Must be 1-${normals.length}`);
          }
          indexStr += '//' + (ni || '');
        }

        return indexStr;
      });

      lines.push(`f ${faceIndices.join(' ')}`);
    }

    return lines.join('\n') + '\n';
  }

  /**
   * Generate accompanying MTL material file
   * @param {string} sessionId
   * @param {string} objPath
   * @param {Object} material
   * @param {Object} options
   * @returns {Promise<string>} MTL file path
   */
  async generateMtlFile(sessionId, objPath, material, options) {
    const mtlName = basename(objPath, '.obj') + '.mtl';
    const mtlPath = join(dirname(objPath), mtlName);
    const absMtlPath = await this.sandboxManager.resolvePath(sessionId, mtlPath);

    const lines = [];
    lines.push('# MTL file generated by CreateObjTool');
    lines.push('');
    lines.push(`newmtl ${options.materialName || 'default_material'}`);

    // Ambient color (Ka)
    if (material.ambient) {
      const { r = 0.2, g = 0.2, b = 0.2 } = material.ambient;
      lines.push(`Ka ${r} ${g} ${b}`);
    }

    // Diffuse color (Kd)
    if (material.diffuse) {
      const { r = 0.8, g = 0.8, b = 0.8 } = material.diffuse;
      lines.push(`Kd ${r} ${g} ${b}`);
    }

    // Specular color (Ks)
    if (material.specular) {
      const { r = 1.0, g = 1.0, b = 1.0 } = material.specular;
      lines.push(`Ks ${r} ${g} ${b}`);
    }

    // Specular exponent (Ns)
    if (material.shininess !== undefined) {
      lines.push(`Ns ${material.shininess}`);
    }

    // Transparency (d or Tr)
    if (material.opacity !== undefined) {
      lines.push(`d ${material.opacity}`);
    }

    // Illumination model (illum)
    if (material.illumination !== undefined) {
      lines.push(`illum ${material.illumination}`);
    }

    // Texture maps
    if (material.diffuseMap) {
      lines.push(`map_Kd ${material.diffuseMap}`);
    }
    if (material.normalMap) {
      lines.push(`bump ${material.normalMap}`);
    }
    if (material.specularMap) {
      lines.push(`map_Ks ${material.specularMap}`);
    }

    const mtlContent = lines.join('\n') + '\n';
    const mtlBuffer = Buffer.from(mtlContent, 'utf-8');

    await this.sandboxManager.ensureParentDir(absMtlPath);
    await writeFile(absMtlPath, mtlBuffer);
    this.sandboxManager.updateSandboxSize(sessionId, mtlBuffer.length);

    return mtlPath;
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
      'create_obj',
      this.execute.bind(this),
      {
        name: 'create_obj',
        description: 'Create a Wavefront OBJ file for 3D models. Accepts structured data (vertices, faces, normals, texture coordinates) or raw OBJ content. Can optionally generate an accompanying MTL material file.',
        inputSchema: {
          type: 'object',
          properties: {
            sessionId: {
              type: 'string',
              description: 'Session ID for sandbox isolation (optional, uses "default" if not provided)'
            },
            path: {
              type: 'string',
              description: 'Output path for the OBJ file within the sandbox (e.g., "models/cube.obj")'
            },
            inputType: {
              type: 'string',
              enum: ['structured', 'raw'],
              default: 'structured',
              description: 'Input type: "structured" for vertex/face arrays, "raw" for raw OBJ content'
            },
            vertices: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  x: { type: 'number' },
                  y: { type: 'number' },
                  z: { type: 'number' }
                },
                required: ['x', 'y', 'z']
              },
              description: 'Array of vertex positions (for structured input)'
            },
            textureCoords: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  u: { type: 'number', minimum: 0, maximum: 1 },
                  v: { type: 'number', minimum: 0, maximum: 1 }
                },
                required: ['u', 'v']
              },
              description: 'Array of texture coordinates (UV mapping, for structured input)'
            },
            normals: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  x: { type: 'number' },
                  y: { type: 'number' },
                  z: { type: 'number' }
                },
                required: ['x', 'y', 'z']
              },
              description: 'Array of vertex normals (for structured input)'
            },
            faces: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  vertices: {
                    type: 'array',
                    items: { type: 'integer', minimum: 1 },
                    minItems: 3,
                    description: 'Vertex indices (1-based)'
                  },
                  textures: {
                    type: 'array',
                    items: { type: 'integer', minimum: 1 },
                    description: 'Texture coordinate indices (1-based, optional)'
                  },
                  normals: {
                    type: 'array',
                    items: { type: 'integer', minimum: 1 },
                    description: 'Normal indices (1-based, optional)'
                  }
                },
                required: ['vertices']
              },
              description: 'Array of face definitions (for structured input)'
            },
            rawContent: {
              type: 'string',
              description: 'Raw OBJ file content (for raw input type)'
            },
            options: {
              type: 'object',
              description: 'OBJ creation options',
              properties: {
                overwrite: {
                  type: 'boolean',
                  default: false,
                  description: 'Overwrite if file already exists'
                },
                createDirectories: {
                  type: 'boolean',
                  default: true,
                  description: 'Create parent directories if needed'
                },
                objectName: {
                  type: 'string',
                  description: 'Name for the object (OBJ "o" directive)'
                },
                groupName: {
                  type: 'string',
                  description: 'Name for the group (OBJ "g" directive)'
                },
                materialLibrary: {
                  type: 'string',
                  description: 'MTL file to reference (OBJ "mtllib" directive)'
                },
                materialName: {
                  type: 'string',
                  description: 'Material name to use (OBJ "usemtl" directive)'
                },
                generateMtl: {
                  type: 'boolean',
                  default: false,
                  description: 'Generate an accompanying MTL material file'
                },
                material: {
                  type: 'object',
                  description: 'Material properties for MTL generation',
                  properties: {
                    ambient: {
                      type: 'object',
                      properties: {
                        r: { type: 'number', minimum: 0, maximum: 1 },
                        g: { type: 'number', minimum: 0, maximum: 1 },
                        b: { type: 'number', minimum: 0, maximum: 1 }
                      }
                    },
                    diffuse: {
                      type: 'object',
                      properties: {
                        r: { type: 'number', minimum: 0, maximum: 1 },
                        g: { type: 'number', minimum: 0, maximum: 1 },
                        b: { type: 'number', minimum: 0, maximum: 1 }
                      }
                    },
                    specular: {
                      type: 'object',
                      properties: {
                        r: { type: 'number', minimum: 0, maximum: 1 },
                        g: { type: 'number', minimum: 0, maximum: 1 },
                        b: { type: 'number', minimum: 0, maximum: 1 }
                      }
                    },
                    shininess: { type: 'number', minimum: 0, maximum: 1000 },
                    opacity: { type: 'number', minimum: 0, maximum: 1 },
                    illumination: { type: 'integer', minimum: 0, maximum: 10 },
                    diffuseMap: { type: 'string', description: 'Path to diffuse texture map' },
                    normalMap: { type: 'string', description: 'Path to normal/bump map' },
                    specularMap: { type: 'string', description: 'Path to specular map' }
                  }
                }
              }
            }
          },
          required: ['path']
        }
      }
    );
  }
}

/**
 * Create a CreateObjTool instance
 * @param {import('./sandbox-manager.js').SandboxManager} sandboxManager
 * @param {Object} [config]
 * @returns {CreateObjTool}
 */
export function createObjTool(sandboxManager, config) {
  return new CreateObjTool(sandboxManager, config);
}

export default CreateObjTool;
