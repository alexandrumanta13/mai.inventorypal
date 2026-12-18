import { ConflictException } from '@nestjs/common';
import { MarketingAssetsService } from './marketing-assets.service';

describe('MarketingAssetsService', () => {
  it('normalizes and stores a new public image', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: 1, ...value })),
    };
    const service = new MarketingAssetsService(repository as any);

    const result = await service.create({
      name: '  Product hero  ',
      url: '  https://cdn.example.com/hero.jpg  ',
      altText: '  Product photo  ',
    });

    expect(result).toEqual(expect.objectContaining({
      name: 'Product hero',
      url: 'https://cdn.example.com/hero.jpg',
      altText: 'Product photo',
      status: 'active',
    }));
  });

  it('rejects duplicate image URLs', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue({ id: 1 }),
    };
    const service = new MarketingAssetsService(repository as any);

    await expect(service.create({
      name: 'Duplicate',
      url: 'https://cdn.example.com/hero.jpg',
    })).rejects.toThrow(ConflictException);
  });
});
