package com.xiangli.catalog;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

@Mapper
interface CatalogMapper {
    @Select("SELECT id,name FROM district ORDER BY id")
    List<Catalog.Option> districts();

    @Select("SELECT id,name FROM tb_shop_type ORDER BY id")
    List<Catalog.Option> categories();
}
