# 306. decoders: fail the build on a dangling id in _data/decoders.yml,
# which would otherwise blank the workbench with a script error in the browser.
Jekyll::Hooks.register :site, :post_read do |site|
  d = site.data["decoders"]
  ids = d["models"].map { |m| m["id"] }
  dup = ids.tally.select { |_, n| n > 1 }.keys
  raise "decoders.yml: duplicate model id #{dup.join(', ')}" unless dup.empty?
  d["models"].each do |m|
    raise "decoders.yml: model #{m["id"]} has unknown parent #{m["parent"]}" if m["parent"] && !ids.include?(m["parent"])
    %w[name date org paper layers width heads kv_heads head_dim attn pos norm ffn vocab ctx params why].each do |k|
      raise "decoders.yml: model #{m["id"]} is missing #{k}" if m[k].nil?
    end
  end
  d["parts"].each do |p|
    p["techniques"].each do |t|
      bad = t["models"] - ids
      raise "decoders.yml: #{p["id"]}/#{t["id"]} names unknown model #{bad.join(', ')}" unless bad.empty?
    end
    none = ids.reject { |i| p["techniques"].any? { |t| t["models"].include?(i) } }
    raise "decoders.yml: no #{p["id"]} technique for #{none.join(', ')}" unless none.empty?
    p["techniques"].each do |t|
      raise "decoders.yml: #{p["id"]}/#{t["id"]} is missing short" if t["short"].nil?
    end
    # the search swaps a part's alternatives, so a model may have only one; the rest must be marked extra
    ids.each do |i|
      alts = p["techniques"].reject { |t| t["extra"] }.select { |t| t["models"].include?(i) }.map { |t| t["id"] }
      raise "decoders.yml: #{i} has #{alts.join(' and ')} in #{p["id"]}; mark all but one extra" if alts.size > 1
    end
  end
end
