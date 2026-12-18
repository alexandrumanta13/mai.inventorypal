import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateMarketingAssetDto } from '../dto/create-marketing-asset.dto';
import {
  MarketingAsset,
  MarketingAssetStatus,
} from '../entities/marketing-asset.entity';

@Injectable()
export class MarketingAssetsService {
  constructor(
    @InjectRepository(MarketingAsset)
    private readonly assetRepository: Repository<MarketingAsset>,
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
}
