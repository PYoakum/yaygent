/**
 * @fileoverview Create Image Tool for generating image files
 * @module create-image-tool
 */

import { writeFile, stat } from 'fs/promises';
import { existsSync } from 'fs';
import { createHash } from 'crypto';
import { extname } from 'path';

/**
 * @typedef {Object} ImageOptions
 * @property {boolean} [overwrite=false] - Overwrite if file exists
 * @property {boolean} [createDirectories=true] - Create parent directories
 * @property {string} [format='png'] - Output format (png, jpg, gif, webp, svg, bmp)
 */

/**
 * Create Image Tool for generating image files from various inputs
 * Allows an LLM to create image files in the sandbox
 */
export class CreateImageTool {
  /**
   * @param {import('./sandbox-manager.js').SandboxManager} sandboxManager
   * @param {Object} [config]
   * @param {number} [config.maxImageSize] - Maximum image file size in bytes
   */
  constructor(sandboxManager, config = {}) {
    if (!sandboxManager) {
      throw new Error('SandboxManager is required for CreateImageTool');
    }

    /** @type {import('./sandbox-manager.js').SandboxManager} */
    this.sandboxManager = sandboxManager;

    /** @type {number} */
    this.maxImageSize = config.maxImageSize || 50 * 1024 * 1024; // 50MB default

    /** @type {string[]} */
    this.supportedFormats = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'tiff'];
  }

  /**
   * Main entry point - create an image file
   * @param {Object} args
   * @param {string} [args.sessionId] - Session ID for sandbox isolation
   * @param {string} args.path - Output path for the image file
   * @param {string} args.inputType - Type of input: 'base64', 'svg', 'raw_bytes', 'data_url'
   * @param {string|number[]} args.data - Image data (base64 string, SVG markup, or byte array)
   * @param {ImageOptions} [args.options] - Image creation options
   * @returns {Promise<Object>} MCP-compatible response
   */
  async execute(args) {
    const {
      sessionId,
      path,
      inputType = 'base64',
      data,
      options = {}
    } = args;

    if (!path) {
      return this.formatError('path is required');
    }
    if (data === undefined || data === null) {
      return this.formatError('data is required');
    }

    // Validate format from path extension
    const ext = extname(path).slice(1).toLowerCase();
    if (ext && !this.supportedFormats.includes(ext)) {
      return this.formatError(`Unsupported image format: ${ext}. Supported formats: ${this.supportedFormats.join(', ')}`);
    }

    // Resolve path within sandbox
    const absPath = await this.sandboxManager.resolvePath(sessionId, path);

    // Check if file exists
    const fileExists = existsSync(absPath);
    if (fileExists && !options.overwrite) {
      return this.formatError(`File already exists: ${path}. Set options.overwrite=true to replace.`);
    }

    // Process input based on type
    let buffer;
    try {
      switch (inputType) {
        case 'base64':
          buffer = this.processBase64(data);
          break;
        case 'svg':
          buffer = this.processSvg(data);
          break;
        case 'raw_bytes':
          buffer = this.processRawBytes(data);
          break;
        case 'data_url':
          buffer = this.processDataUrl(data);
          break;
        default:
          return this.formatError(`Unknown input type: ${inputType}. Valid types: base64, svg, raw_bytes, data_url`);
      }
    } catch (err) {
      return this.formatError(`Failed to process image data: ${err.message}`);
    }

    // Validate size
    if (buffer.length > this.maxImageSize) {
      return this.formatError(`Image size ${buffer.length} bytes exceeds maximum ${this.maxImageSize} bytes`);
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

    // Write the image file
    await writeFile(absPath, buffer);

    // Update size tracking
    const existingSize = fileExists ? (await stat(absPath).catch(() => ({ size: 0 }))).size : 0;
    this.sandboxManager.updateSandboxSize(sessionId, buffer.length - existingSize);

    // Calculate checksum
    const checksum = this.calculateChecksum(buffer);

    const stats = await stat(absPath);

    return this.formatResponse({
      success: true,
      path,
      size: stats.size,
      checksum: `sha256:${checksum}`,
      format: ext || 'unknown',
      inputType,
      created: stats.birthtime.toISOString()
    });
  }

  /**
   * Process base64 encoded image data
   * @param {string} data - Base64 encoded string
   * @returns {Buffer}
   */
  processBase64(data) {
    if (typeof data !== 'string') {
      throw new Error('Data must be a base64 string for inputType "base64"');
    }
    // Remove any whitespace
    const cleaned = data.replace(/\s/g, '');
    // Validate base64 format
    const base64Regex = /^[A-Za-z0-9+/]*={0,2}$/;
    if (!base64Regex.test(cleaned)) {
      throw new Error('Invalid base64 encoding');
    }
    return Buffer.from(cleaned, 'base64');
  }

  /**
   * Process SVG markup
   * @param {string} data - SVG markup string
   * @returns {Buffer}
   */
  processSvg(data) {
    if (typeof data !== 'string') {
      throw new Error('Data must be an SVG string for inputType "svg"');
    }
    // Basic SVG validation - check for svg tag
    if (!data.includes('<svg') || !data.includes('</svg>')) {
      throw new Error('Invalid SVG: must contain <svg> element');
    }
    return Buffer.from(data, 'utf-8');
  }

  /**
   * Process raw byte array
   * @param {number[]} data - Array of bytes (0-255)
   * @returns {Buffer}
   */
  processRawBytes(data) {
    if (!Array.isArray(data)) {
      throw new Error('Data must be an array of bytes for inputType "raw_bytes"');
    }
    // Validate each byte is 0-255
    for (let i = 0; i < data.length; i++) {
      if (typeof data[i] !== 'number' || data[i] < 0 || data[i] > 255 || !Number.isInteger(data[i])) {
        throw new Error(`Invalid byte value at index ${i}: ${data[i]}. Must be integer 0-255.`);
      }
    }
    return Buffer.from(data);
  }

  /**
   * Process data URL (e.g., data:image/png;base64,...)
   * @param {string} data - Data URL string
   * @returns {Buffer}
   */
  processDataUrl(data) {
    if (typeof data !== 'string') {
      throw new Error('Data must be a data URL string for inputType "data_url"');
    }
    // Parse data URL
    const match = data.match(/^data:([^;,]+)?(?:;([^,]+))?,(.*)$/);
    if (!match) {
      throw new Error('Invalid data URL format. Expected: data:[<mediatype>][;base64],<data>');
    }

    const [, mimeType, encoding, payload] = match;

    if (encoding === 'base64') {
      return Buffer.from(payload, 'base64');
    } else {
      // URL-encoded or plain text
      return Buffer.from(decodeURIComponent(payload), 'utf-8');
    }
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
      'create_image',
      this.execute.bind(this),
      {
        name: 'create_image',
        description: 'Create an image file in the sandbox from various input types (base64, SVG markup, raw bytes, or data URL). Supports PNG, JPG, GIF, WebP, SVG, BMP, ICO, and TIFF formats.',
        inputSchema: {
          type: 'object',
          properties: {
            sessionId: {
              type: 'string',
              description: 'Session ID for sandbox isolation (optional, uses "default" if not provided)'
            },
            path: {
              type: 'string',
              description: 'Output path for the image file within the sandbox (e.g., "images/logo.png")'
            },
            inputType: {
              type: 'string',
              enum: ['base64', 'svg', 'raw_bytes', 'data_url'],
              default: 'base64',
              description: 'Type of input data: base64 (encoded image), svg (SVG markup), raw_bytes (byte array), data_url (data: URL)'
            },
            data: {
              oneOf: [
                { type: 'string' },
                { type: 'array', items: { type: 'integer', minimum: 0, maximum: 255 } }
              ],
              description: 'The image data: base64 string, SVG markup, data URL, or array of bytes (0-255)'
            },
            options: {
              type: 'object',
              description: 'Image creation options',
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
                }
              }
            }
          },
          required: ['path', 'data']
        }
      }
    );
  }
}

/**
 * Create a CreateImageTool instance
 * @param {import('./sandbox-manager.js').SandboxManager} sandboxManager
 * @param {Object} [config]
 * @returns {CreateImageTool}
 */
export function createImageTool(sandboxManager, config) {
  return new CreateImageTool(sandboxManager, config);
}

export default CreateImageTool;
