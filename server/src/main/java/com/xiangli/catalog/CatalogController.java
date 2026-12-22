package com.xiangli.catalog;

import com.xiangli.shared.PortfolioRead;
import com.xiangli.account.Accounts;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class CatalogController {
    private final Catalog catalog;
    private final Accounts accounts;

    CatalogController(Catalog catalog, Accounts accounts) {
        this.catalog = catalog;
        this.accounts = accounts;
    }

    @PortfolioRead
    @GetMapping("/catalog/filters")
    Catalog.Filters filters() {
        return catalog.filters();
    }

    @PortfolioRead
    @GetMapping({"/shops", "/shops/nearby"})
    Catalog.Page shops(@RequestParam(required = false) String q, @RequestParam(required = false) Integer district,
                       @RequestParam(required = false) Integer category, @RequestParam(defaultValue = "false") boolean open,
                       @RequestParam(defaultValue = "false") boolean voucher, @RequestParam(required = false) Integer budget,
                       @RequestParam(required = false) Double lng, @RequestParam(required = false) Double lat,
                       @RequestParam(defaultValue = "distance") String sort, @RequestParam(defaultValue = "1") int page) {
        return catalog.search(new Catalog.Search(q, district, category, open, voucher, budget, lng, lat, sort, page));
    }

    @PortfolioRead
    @GetMapping("/shops/{id}")
    Catalog.Shop shop(@PathVariable long id) {
        return catalog.shop(id);
    }

    @GetMapping("/merchant/shops")
    List<Catalog.Shop> merchantShops(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return catalog.merchantShops(accounts.require(auth, Accounts.Role.MERCHANT).id());
    }
}
