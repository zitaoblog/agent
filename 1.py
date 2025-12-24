import json

# 读取原始JSON文件
input_file = "./data/office_scene_graph_70000.json"
output_file = "processed_office_scene_graph.json"

with open(input_file, 'r', encoding='utf-8') as f:
    data = json.load(f)

# 处理每个节点
processed_nodes = []
for node in data.get('nodes', []):
    # 复制需要保留的字段
    processed_node = {
        'id': node['id'],
        'category': node['category'],
        'caption': node['caption'],
        # 处理center坐标，保留3位小数
        'center': [round(coord, 3) for coord in node['center']]
    }
    processed_nodes.append(processed_node)

# 保留edges不变
processed_data = {
    'nodes': processed_nodes,
    'edges': data.get('edges', [])
}

# 写入处理后的JSON文件
with open(output_file, 'w', encoding='utf-8') as f:
    json.dump(processed_data, f, ensure_ascii=False, indent=2)

print(f"处理完成，结果已保存至 {output_file}")