import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateMarketingAssetDto } from '../dto/create-marketing-asset.dto';
import { UploadMarketingAssetDto } from '../dto/upload-marketing-asset.dto';
import {
  MarketingAsset,
  MarketingAssetStatus,
} from '../entities/marketing-asset.entity';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const SAFE_FILENAME_REGEX = /^[a-f0-9]{24,64}\.(png|jpg|webp|gif)$/;

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

@Injectable()
export class MarketingAssetsService {
  constructor(
    @InjectRepository(MarketingAsset)
    private readonly assetRepository: Repository<MarketingAsset>,
    @Optional()
    private readonly configService?: ConfigService,
  ) {}

  findAll(): Promise<MarketingAsset[]> {
    return this.assetRepository.find({
      where: { status: MarketingAssetStatus.ACTIVE },
      order: { updatedAt: 'DESC' },
    });
  }

  async create(dto: CreateMarketingAssetDto): Promise<MarketingAsset> {
    const url = dto.url.trim();
    const existing = await this.assetRepository.findOne({ where: { url } });
    if (existing) {
      throw new ConflictException('This image URL already exists in the asset library.');
    }

    return this.assetRepository.save(this.assetRepository.create({
      name: dto.name.trim(),
      url,
      altText: dto.altText?.trim() || '',
      mimeType: dto.mimeType?.trim() || null,
      width: dto.width || null,
      height: dto.height || null,
      status: MarketingAssetStatus.ACTIVE,
    }));
  }

  async upload(dto: UploadMarketingAssetDto): Promise<MarketingAsset> {
    const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      String(dto.dataUrl || '').trim(),
    );
    if (!match) {
      throw new BadRequestException(
        'Only PNG, JPEG, WEBP, and GIF images are supported for email assets.',
      );
    }

    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
      throw new BadRequestException('Image file size must be between 1 byte and 5 MB.');
    }

    const detected = this.detectMagicMimeAndExt(buffer);
    if (!detected) {
      throw new BadRequestException(
        'Uploaded file signature does not match a valid PNG, JPEG, WEBP, or GIF image.',
      );
    }

    const hash = createHash('sha256').update(buffer).digest('hex').slice(0, 32);
    const filename = `${hash}.${detected.ext}`;
    const storageDir = this.resolveStorageDir();
    fs.mkdirSync(storageDir, { recursive: true });
    const fullPath = path.join(storageDir, filename);
    if (!fs.existsSync(fullPath)) {
      fs.writeFileSync(fullPath, buffer, { mode: 0o644 });
    }

    const publicBaseUrl = (
      this.configService?.get<string>('MARKETING_PUBLIC_APP_URL')
      || process.env.MARKETING_PUBLIC_APP_URL
      || 'https://mailpal.inventorypal.ro'
    ).replace(/\/+$/, '');
    const publicUrl = `${publicBaseUrl}/api/marketing/assets/files/${filename}`;

    const existing = await this.assetRepository.findOne({ where: { url: publicUrl } });
    if (existing) {
      return existing;
    }

    return this.assetRepository.save(this.assetRepository.create({
      name: dto.name.trim(),
      url: publicUrl,
      altText: dto.altText?.trim() || dto.name.trim(),
      mimeType: detected.mime,
      width: null,
      height: null,
      status: MarketingAssetStatus.ACTIVE,
    }));
  }

  readUploadedFile(filename: string): { buffer: Buffer; mimeType: string } {
    const clean = String(filename || '').trim().toLowerCase();
    if (!SAFE_FILENAME_REGEX.test(clean)) {
      throw new NotFoundException('Asset file not found.');
    }
    const ext = clean.split('.').pop() || '';
    const mimeType = EXT_TO_MIME[ext];
    if (!mimeType) {
      throw new NotFoundException('Asset file not found.');
    }

    const fullPath = path.join(this.resolveStorageDir(), clean);
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('Asset file not found.');
    }
    return {
      buffer: fs.readFileSync(fullPath),
      mimeType,
    };
  }

  private detectMagicMimeAndExt(buffer: Buffer): { mime: string; ext: string } | null {
    if (
      buffer.length >= 8
      && buffer[0] === 0x89
      && buffer[1] === 0x50
      && buffer[2] === 0x4e
      && buffer[3] === 0x47
    ) {
      return { mime: 'image/png', ext: 'png' };
    }
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return { mime: 'image/jpeg', ext: 'jpg' };
    }
    if (
      buffer.length >= 12
      && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
      && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return { mime: 'image/webp', ext: 'webp' };
    }
    if (buffer.length >= 6 && buffer.subarray(0, 4).toString('ascii') === 'GIF8') {
      return { mime: 'image/gif', ext: 'gif' };
    }
    return null;
  }

  private resolveStorageDir(): string {
    const configured =
      this.configService?.get<string>('MARKETING_ASSETS_STORAGE_DIR')
      || process.env.MARKETING_ASSETS_STORAGE_DIR;
    if (configured?.trim()) {
      return configured.trim();
    }
    const sharedProdParent = '/srv/mailpal/shared';
    if (fs.existsSync(sharedProdParent)) {
      return path.join(sharedProdParent, 'uploads', 'marketing-assets');
    }
    return path.join(process.cwd(), 'uploads', 'marketing-assets');
  }
}
