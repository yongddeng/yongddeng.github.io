# 305. mixtral: fail the build on a dangling id in _data/toy.yml, which would
# otherwise blank the side pane with a script error in the browser.
Jekyll::Hooks.register :site, :post_read do |site|
  d = site.data["toy"]
  pre = d["prerequisites"].map { |p| p["id"] }
  dup = pre.tally.select { |_, n| n > 1 }.keys
  raise "toy.yml: duplicate prerequisite id #{dup.join(', ')}" unless dup.empty?
  d["prerequisites"].each do |p|
    raise "toy.yml: prerequisite #{p["id"]} is missing its title" if p["title"].nil?
    raise "toy.yml: prerequisite #{p["id"]} is missing its points" if p["points"].nil?
  end
  filed = []
  d["components"].each do |c|
    %w[id n name nav pre steps].each do |k|
      raise "toy.yml: component #{c["id"]} is missing #{k}" if c[k].nil?
    end
    bad = c["pre"] - pre
    raise "toy.yml: component #{c["id"]} names unknown prerequisite #{bad.join(', ')}" unless bad.empty?
    filed += c["pre"]
  end
  stray = pre - filed
  raise "toy.yml: prerequisite #{stray.join(', ')} is filed under no component" unless stray.empty?
  twice = filed.tally.select { |_, n| n > 1 }.keys
  raise "toy.yml: prerequisite #{twice.join(', ')} is filed under two components" unless twice.empty?
  # toy.js draws one step a row of its STEPS table
  table = File.read(File.join(site.source, "assets/js/toy.js"))[/^\tconst STEPS = \[\n(.*?)^\t\];/m, 1]
  raise "check_toy.rb: no STEPS table in toy.js" if table.nil?
  drawn = table.lines.size
  raise "toy.yml: toy.js is drawn for #{drawn} steps, the file has #{d["steps"].size}" unless d["steps"].size == drawn
  ids = d["notation"].flat_map { |g| g["rows"].map { |n| n["id"] } }
  dup = ids.tally.select { |_, n| n > 1 }.keys
  raise "toy.yml: duplicate symbol id #{dup.join(', ')}" unless dup.empty?
  steps = d["components"].flat_map { |c| c["steps"] }.sort
  raise "toy.yml: the components' steps must cover 0..#{d["steps"].size - 1} once each" unless steps == (0...d["steps"].size).to_a
  d["steps"].each_with_index do |s, i|
    %w[title name uses notation lines remarks].each do |k|
      raise "toy.yml: step #{i + 1} is missing #{k}" if s[k].nil?
    end
    bad = s["uses"] - pre
    raise "toy.yml: step #{i + 1} uses unknown prerequisite #{bad.join(', ')}" unless bad.empty?
    bad = s["notation"] - ids
    raise "toy.yml: step #{i + 1} names unknown symbol #{bad.join(', ')}" unless bad.empty?
    raise "toy.yml: step #{i + 1} has a line without say or eq" unless s["lines"].all? { |l| l["say"] && l["eq"] }
  end
end
