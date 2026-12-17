import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { searchQuerySchema, type SearchQueryInput } from '@george/shared';
import { AuthUser } from '../../common/context';
import { CurrentUserOptional, Public, RateLimitPolicy } from '../../common/decorators';
import { ZQuery } from '../../common/validation';
import { SearchService } from './search.service';

@ApiTags('search')
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Public()
  @RateLimitPolicy('search')
  @Get()
  @ApiOperation({
    summary: 'Search published profiles by name, occupation, service, organisation or county',
    description:
      'Guard: @Public (session optional). Rate limits: RATE_LIMIT_SEARCH_PER_MINUTE per user/IP, DAILY_SEARCH_CAP_PER_USER / DAILY_SEARCH_CAP_PER_IP, cursor depth capped by SEARCH_MAX_PAGE_DEPTH, page size SEARCH_PAGE_SIZE. Trigram typo-tolerant matches over PUBLIC fields only; results contain only PUBLIC fields; blocked profiles are excluded for the blocked viewer.',
  })
  find(
    @CurrentUserOptional() viewer: AuthUser | null,
    @ZQuery(searchQuerySchema) query: SearchQueryInput,
  ) {
    return this.search.search(viewer?.id ?? null, query);
  }
}
